// Purpose: voice and video calls between the two people of a conversation, peer to peer (WebRTC). The API only passes the offer and the
// answer between the two portals (LiveHub) and never carries the audio or video; nothing about a call is stored except a "missed call"
// message when a call goes unanswered.
// Main functions: SettingsAsync (STUN servers from Calls:IceServers; with Calls:RelayEndpoint, the Azure Communication Services TURN relay
// with credentials issued to the API's own Azure identity, cached until shortly before they expire, so two strict networks still connect
// through Azure; or, without Azure, Calls:TurnUrls with Calls:TurnSecret for a self-hosted TURN server such as coturn, given time-limited
// credentials signed with the shared secret), PlaceAsync (rings the other person's open portal), AnswerAsync, EndAsync.
// Media is always encrypted end to end by WebRTC (DTLS-SRTP); a relay only forwards packets it cannot read.
// A call is with one person: a direct chat, or staff calling the member of an office conversation; a member cannot ring "the parish office".

using Azure.Communication.NetworkTraversal;
using Azure.Core;
using ParishLife.Api.DTOs.Communications;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;

namespace ParishLife.Api.Services.Communications;

public class CallService(InboxService inbox, LiveHub live, ICurrentActor actor, TimeProvider clock, IConfiguration configuration, TokenCredential credential,
    ILogger<CallService> log)
{
    private static readonly TimeSpan RingFor = TimeSpan.FromSeconds(60), LastsAtMost = TimeSpan.FromHours(4);
    private static DomainException Missing() => new("resource_not_found", "The requested call is unavailable.", FailureKind.NotFound);

    // The relay credentials last 48 hours; they are asked for again a day before they end. ponytail: one cache per API instance.
    private static (DateTimeOffset Until, CallIceServerDto[] Servers) relay;

    public async Task<CallSettingsDto> SettingsAsync(CancellationToken ct)
    {
        var stun = (configuration.GetSection("Calls:IceServers").Get<string[]>() ?? [])
            .Where(url => url.StartsWith("stun:", StringComparison.Ordinal))
            .Select(url => new CallIceServerDto { Urls = [url] });
        return new CallSettingsDto { IceServers = [.. stun, .. Turn(), .. await RelayAsync(ct)] };
    }

    // The TURN REST credential scheme (coturn "use-auth-secret"): username = expiry in Unix seconds, credential = HMAC-SHA1 of it with the
    // shared secret, so the secret never leaves the API and a copied credential stops working after a day.
    private CallIceServerDto[] Turn()
    {
        var urls = configuration.GetSection("Calls:TurnUrls").Get<string[]>() ?? [];
        var secret = configuration["Calls:TurnSecret"];
        if (urls.Length == 0 || string.IsNullOrWhiteSpace(secret))
            return [];
        var username = clock.GetUtcNow().AddDays(1).ToUnixTimeSeconds().ToString(System.Globalization.CultureInfo.InvariantCulture);
        var credential = Convert.ToBase64String(System.Security.Cryptography.HMACSHA1.HashData(
            System.Text.Encoding.UTF8.GetBytes(secret), System.Text.Encoding.UTF8.GetBytes(username)));
        return [new CallIceServerDto { Urls = urls, Username = username, Credential = credential }];
    }

    // Startup check, like the other secret groups: both TURN settings or neither, and only turn:/turns: addresses.
    public static string? ConfigurationProblem(IConfiguration configuration)
    {
        var urls = configuration.GetSection("Calls:TurnUrls").Get<string[]>() ?? [];
        if (urls.Length == 0 != string.IsNullOrWhiteSpace(configuration["Calls:TurnSecret"]))
            return "Calls needs both Calls:TurnUrls and Calls:TurnSecret, or neither; only one is set.";
        return urls.All(url => url.StartsWith("turn:", StringComparison.Ordinal) || url.StartsWith("turns:", StringComparison.Ordinal))
            ? null : "Calls:TurnUrls takes turn: or turns: addresses only.";
    }

    private async Task<CallIceServerDto[]> RelayAsync(CancellationToken ct)
    {
        var endpoint = configuration["Calls:RelayEndpoint"];
        if (string.IsNullOrWhiteSpace(endpoint))
            return [];
        var now = clock.GetUtcNow();
        if (relay.Until > now)
            return relay.Servers;
        try
        {
            var issued = (await new CommunicationRelayClient(new Uri(endpoint), credential).GetRelayConfigurationAsync(cancellationToken: ct)).Value;
            var servers = issued.IceServers
                .Select(server => new CallIceServerDto { Urls = [.. server.Urls], Username = server.Username, Credential = server.Credential })
                .ToArray();
            relay = (issued.ExpiresOn.AddDays(-1) > now ? issued.ExpiresOn.AddDays(-1) : now.AddMinutes(30), servers);
            return servers;
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            // Calls still try direct and STUN connections; the relay is asked for again on the next call.
            log.LogWarning(error, "The Azure Communication Services relay configuration could not be issued.");
            return [];
        }
    }

    public async Task<CallDto> PlaceAsync(string parish, string conversation, PlaceCallDto request, CancellationToken ct)
    {
        var item = await inbox.AccessibleAsync(parish, conversation, ct);
        var others = item.ParticipantAccountIds.Where(p => p != actor.AccountId).Distinct(StringComparer.Ordinal).ToArray();
        var participant = item.ParticipantAccountIds.Contains(actor.AccountId, StringComparer.Ordinal);
        if (item.Kind == "Office" && participant || others.Length != 1)
            throw new DomainException("invalid_input", "A call is with one person. Write to the parish office instead.");
        var callee = others[0];
        var now = clock.GetUtcNow();
        // Forget calls whose tabs went away without ending them.
        foreach (var old in live.Calls.Values.Where(c => !c.Answered && now - c.StartedAt > RingFor || now - c.StartedAt > LastsAtMost))
            live.Calls.TryRemove(old.Id, out _);
        if (live.Calls.Values.Any(c => c.CallerAccountId == callee || c.CalleeAccountId == callee))
            throw new DomainException("call_busy", "This person is already on a call.", FailureKind.Conflict);
        if (!live.Online(callee))
        {
            await MissedAsync(parish, conversation, request.Video, ct);
            return new CallDto { Ringing = false };
        }
        var call = new LiveCall
        {
            Id = Guid.NewGuid().ToString("N"), ParishId = parish, ConversationId = conversation, CallerAccountId = actor.AccountId,
            CalleeAccountId = callee, Video = request.Video, StartedAt = now
        };
        live.Calls[call.Id] = call;
        live.Publish(callee, new { type = "call", callId = call.Id, parishId = parish, conversationId = conversation, from = actor.AccountId, video = call.Video, sdp = request.Sdp });
        return new CallDto { Id = call.Id, Ringing = true };
    }

    public void Answer(string id, AnswerCallDto request)
    {
        if (!live.Calls.TryGetValue(id, out var call) || call.CalleeAccountId != actor.AccountId || call.Answered)
            throw Missing();
        call.Answered = true;
        live.Publish(call.CallerAccountId, new { type = "call-answer", callId = id, sdp = request.Sdp });
        live.Publish(call.CalleeAccountId, new { type = "call-taken", callId = id }); // the callee's other tabs stop ringing
    }

    public async Task EndAsync(string id, EndCallDto request, CancellationToken ct)
    {
        if (!live.Calls.TryGetValue(id, out var call) || call.CallerAccountId != actor.AccountId && call.CalleeAccountId != actor.AccountId)
            throw Missing();
        if (!live.Calls.TryRemove(id, out _)) return;
        foreach (var account in new[] { call.CallerAccountId, call.CalleeAccountId })
            live.Publish(account, new { type = "call-end", callId = id, reason = request.Reason });
        if (!call.Answered && call.CallerAccountId == actor.AccountId && request.Reason is "Cancelled" or "NoAnswer")
            await MissedAsync(call.ParishId, call.ConversationId, call.Video, ct);
    }

    // The unanswered call stays in the chat, from the caller, like any message (with its notice).
    private Task MissedAsync(string parish, string conversation, bool video, CancellationToken ct)
        => inbox.PostAsync(parish, conversation, new PostInboxMessageDto { OperationId = Guid.NewGuid(), Body = video ? "Missed video call" : "Missed voice call" }, ct);
}
