// Purpose: voice and video calls between the two people of a conversation, peer to peer (WebRTC). The API only passes the offer and the
// answer between the two portals (LiveHub) and never carries the audio or video; nothing about a call is stored except a "missed call"
// message when a call goes unanswered.
// Main functions: SettingsAsync (STUN servers from Calls:IceServers; with Calls:RelayEndpoint, the Azure Communication Services TURN relay
// with credentials issued to the API's own Azure identity, cached until shortly before they expire, so two strict networks still connect
// through Azure; or, without Azure, Calls:TurnUrls with Calls:TurnSecret for a self-hosted TURN server such as coturn, given time-limited
// credentials signed with the shared secret; or Cloudflare's TURN relay with Calls:CloudflareTurnKeyId and Calls:CloudflareTurnToken, whose
// short-lived credentials the API asks Cloudflare for and caches for an hour), PlaceAsync (rings the other person's open portal, unless
// the parish has turned that kind of call off: ParishCallSettingsService),
// Answer, Candidates (each side's network candidates go to the other as they are found: trickle ICE), EndAsync, Pending.
// When the other person has ParishLife closed everywhere, their devices with push allowed are rung (a high-urgency push that lives one
// minute); the call then waits as it would ring, and the tab they open receives it with the caller's candidates so far (Pending).
// Unanswered, the ringing notice is replaced by a quiet "missed call" one.
// Media is always encrypted end to end by WebRTC (DTLS-SRTP); a relay only forwards packets it cannot read.
// A call is with one person: a direct chat, or staff calling the member of an office conversation; a member cannot ring "the parish office".

using System.Net.Http.Json;
using Azure.Communication.NetworkTraversal;
using Azure.Core;
using Microsoft.AspNetCore.Identity;
using ParishLife.Api.Identity;
using ParishLife.Api.DTOs.Communications;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;

namespace ParishLife.Api.Services.Communications;

public class CallService(InboxService inbox, LiveHub live, ICurrentActor actor, TimeProvider clock, IConfiguration configuration, TokenCredential credential,
    IHttpClientFactory http, DeliveryService delivery, WebPushSender push, IUserStore<ParishUser> users, ILogger<CallService> log,
    ParishCallSettingsService switches)
{
    internal const string CloudflareClient = "cloudflare-turn";
    private static readonly TimeSpan RingFor = TimeSpan.FromSeconds(60), LastsAtMost = TimeSpan.FromHours(4);
    private static DomainException Missing() => new("resource_not_found", "The requested call is unavailable.", FailureKind.NotFound);

    // The relay credentials last 48 hours; they are asked for again a day before they end. ponytail: one cache per API instance.
    private static (DateTimeOffset Until, CallIceServerDto[] Servers) relay;

    // Cloudflare's credentials last 8 hours and are reused for one: a call starts with a pass at most about 70 minutes old (the portal
    // keeps the settings 10 minutes) and lasts at most 4 hours. ponytail: one cache per API instance.
    private static (DateTimeOffset Until, CallIceServerDto[] Servers) cloudflare;

    public async Task<CallSettingsDto> SettingsAsync(CancellationToken ct)
    {
        var stun = (configuration.GetSection("Calls:IceServers").Get<string[]>() ?? [])
            .Where(url => url.StartsWith("stun:", StringComparison.Ordinal))
            .Select(url => new CallIceServerDto { Urls = [url] });
        return new CallSettingsDto { IceServers = [.. stun, .. Turn(), .. await CloudflareAsync(ct), .. await RelayAsync(ct)] };
    }

    // POST rtc.live.cloudflare.com/v1/turn/keys/{key}/credentials/generate-ice-servers with the key's API token (never sent to the browser).
    // Only the TURN entries are kept (the STUN ones repeat Calls:IceServers), without port 53, which browsers block: the portal gathers every
    // route before ringing, so a dead address would only make each call wait.
    private async Task<CallIceServerDto[]> CloudflareAsync(CancellationToken ct)
    {
        var key = configuration["Calls:CloudflareTurnKeyId"];
        var token = configuration["Calls:CloudflareTurnToken"];
        if (string.IsNullOrWhiteSpace(key) || string.IsNullOrWhiteSpace(token))
            return [];
        var now = clock.GetUtcNow();
        if (cloudflare.Until > now)
            return cloudflare.Servers;
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post,
                $"https://rtc.live.cloudflare.com/v1/turn/keys/{Uri.EscapeDataString(key)}/credentials/generate-ice-servers")
            {
                Content = JsonContent.Create(new { ttl = 8 * 3600 })
            };
            request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
            using var response = await http.CreateClient(CloudflareClient).SendAsync(request, ct);
            response.EnsureSuccessStatusCode();
            var issued = await response.Content.ReadFromJsonAsync<CloudflareIceServers>(ct);
            var servers = (issued?.IceServers ?? [])
                .Where(server => !string.IsNullOrEmpty(server.Username) && !string.IsNullOrEmpty(server.Credential))
                .Select(server => new CallIceServerDto
                {
                    Urls = [.. server.Urls.Where(url => url.StartsWith("turn", StringComparison.Ordinal) && !url.Contains(":53?", StringComparison.Ordinal)
                        && !url.EndsWith(":53", StringComparison.Ordinal))],
                    Username = server.Username, Credential = server.Credential
                })
                .Where(server => server.Urls.Length > 0)
                .ToArray();
            cloudflare = (now.AddHours(1), servers);
            return servers;
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            // Calls still try direct and STUN connections; Cloudflare is asked again on the next call.
            log.LogWarning(error, "Cloudflare's TURN relay credentials could not be issued.");
            return [];
        }
    }

    // Cloudflare's answer: { "iceServers": [ { "urls": [...], "username": "...", "credential": "..." } ] }.
    private sealed class CloudflareIceServers
    {
        public CloudflareIceServer[] IceServers { get; set; } = [];
    }

    private sealed class CloudflareIceServer
    {
        public string[] Urls { get; set; } = [];

        public string? Username { get; set; }

        public string? Credential { get; set; }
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

    // Startup check, like the other secret groups: both TURN settings or neither (and both Cloudflare settings or neither), and only
    // turn:/turns: addresses.
    public static string? ConfigurationProblem(IConfiguration configuration)
    {
        var urls = configuration.GetSection("Calls:TurnUrls").Get<string[]>() ?? [];
        if (urls.Length == 0 != string.IsNullOrWhiteSpace(configuration["Calls:TurnSecret"]))
            return "Calls needs both Calls:TurnUrls and Calls:TurnSecret, or neither; only one is set.";
        if (string.IsNullOrWhiteSpace(configuration["Calls:CloudflareTurnKeyId"]) != string.IsNullOrWhiteSpace(configuration["Calls:CloudflareTurnToken"]))
            return "Calls needs both Calls:CloudflareTurnKeyId and Calls:CloudflareTurnToken, or neither; only one is set.";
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
        // The parish may have turned video or voice calls off (ParishCallSettingsService); nothing rings then.
        await switches.RequireAllowedAsync(parish, request.Video, ct);
        var callee = others[0];
        var now = clock.GetUtcNow();
        // Forget calls whose tabs went away without ending them.
        foreach (var old in live.Calls.Values.Where(c => !c.Answered && now - c.StartedAt > RingFor || now - c.StartedAt > LastsAtMost))
            live.Calls.TryRemove(old.Id, out _);
        if (live.Calls.Values.Any(c => c.CallerAccountId == callee || c.CalleeAccountId == callee))
            throw new DomainException("call_busy", "This person is already on a call.", FailureKind.Conflict);
        var call = new LiveCall
        {
            Id = Guid.NewGuid().ToString("N"), ParishId = parish, ConversationId = conversation, CallerAccountId = actor.AccountId,
            CalleeAccountId = callee, Video = request.Video, StartedAt = now, Offer = request.Sdp
        };
        if (!live.Online(callee))
        {
            // ParishLife closed on every device (owner, 29 November 2026): ring their phone or computer through push where they allowed it
            if (!await PushToCalleeAsync(call, ringing: true, ct))
            {
                await MissedAsync(parish, conversation, request.Video, ct);
                return new CallDto { Ringing = false };
            }
            call.Pushed = true;
        }
        live.Calls[call.Id] = call;
        if (!call.Pushed)
            live.Publish(callee, Ring(call));
        return new CallDto { Id = call.Id, Ringing = true, Pushed = call.Pushed };
    }

    private static object Ring(LiveCall call) => new
    {
        type = "call", callId = call.Id, parishId = call.ParishId, conversationId = call.ConversationId, from = call.CallerAccountId,
        video = call.Video, sdp = call.Offer
    };

    // A call still ringing for this account, for a tab that has just opened (after a push, or a reload): the ring, then the caller's
    // candidates so far. Only for the tab that opened; the account's other tabs had it already.
    public IReadOnlyList<object> Pending(string account)
    {
        var now = clock.GetUtcNow();
        var events = new List<object>();
        foreach (var call in live.Calls.Values.Where(c => c.CalleeAccountId == account && !c.Answered && now - c.StartedAt < RingFor))
        {
            events.Add(Ring(call));
            lock (call)
                if (call.CallerCandidates.Count > 0)
                    events.Add(new { type = "call-candidate", callId = call.Id, candidates = call.CallerCandidates.ToArray() });
        }
        return events;
    }

    // The callee's devices that allow push get "Incoming voice/video call — <caller>" (one minute to live, high urgency, so it arrives at
    // once and not after the ring is over), or later the quiet "missed call" under the same tag. False when there is nobody to reach:
    // push not set up, turned off, or no device.
    private async Task<bool> PushToCalleeAsync(LiveCall call, bool ringing, CancellationToken ct)
    {
        if (!push.Configured)
            return false;
        var target = await delivery.TargetAsync(call.CalleeAccountId, ct);
        if (target is null || !target.Preferences.Push || target.Devices.Count == 0)
            return false;
        var caller = (await users.FindByIdAsync(call.CallerAccountId, ct))?.DisplayName;
        var arabic = string.Equals(target.Preferences.Language, "ar", StringComparison.OrdinalIgnoreCase);
        var title = (ringing, call.Video, arabic) switch
        {
            (true, true, false) => "Incoming video call", (true, false, false) => "Incoming voice call",
            (true, true, true) => "مكالمة فيديو واردة", (true, false, true) => "مكالمة صوتية واردة",
            (false, true, false) => "Missed video call", (false, false, false) => "Missed voice call",
            (false, true, true) => "مكالمة فيديو فائتة", _ => "مكالمة صوتية فائتة"
        };
        var payload = new
        {
            title, body = string.IsNullOrWhiteSpace(caller) ? (arabic ? "من رعيتك" : "From your parish") : caller, url = "/index.html",
            kind = ringing ? "call" : "call-end", tag = "call-" + call.Id
        };
        var sent = await Task.WhenAll(target.Devices.Select(device =>
            push.SendAsync(device.Value, payload, ct, ttlSeconds: ringing ? 60 : 3600, urgency: ringing ? "high" : "normal")));
        return sent.Contains(PushSendResult.Sent);
    }

    public void Answer(string id, AnswerCallDto request)
    {
        if (!live.Calls.TryGetValue(id, out var call) || call.CalleeAccountId != actor.AccountId || call.Answered)
            throw Missing();
        call.Answered = true;
        live.Publish(call.CallerAccountId, new { type = "call-answer", callId = id, sdp = request.Sdp });
        live.Publish(call.CalleeAccountId, new { type = "call-taken", callId = id }); // the callee's other tabs stop ringing
    }

    // Trickle ICE (owner, 29 November 2026: calls were slow to start and stuck on "connecting"): the offer and answer go at once and
    // each side's candidates follow as the browser finds them, so a relay route that takes a few seconds is not cut off. Only the two
    // people of the call may send them, and they go only to the other one.
    public void Candidates(string id, CallCandidatesDto request)
    {
        if (!live.Calls.TryGetValue(id, out var call) || call.CallerAccountId != actor.AccountId && call.CalleeAccountId != actor.AccountId)
            throw Missing();
        var to = call.CallerAccountId == actor.AccountId ? call.CalleeAccountId : call.CallerAccountId;
        if (to == call.CalleeAccountId)
            lock (call)
            {
                // kept for a tab of the callee's that opens later (after a push); the newest 60 are plenty for one call
                call.CallerCandidates.AddRange(request.Candidates.Select(c => (object)new { candidate = c.Candidate, sdpMid = c.SdpMid, sdpMLineIndex = c.SdpMLineIndex }));
                if (call.CallerCandidates.Count > 60)
                    call.CallerCandidates.RemoveRange(0, call.CallerCandidates.Count - 60);
            }
        live.Publish(to, new
        {
            type = "call-candidate", callId = id,
            candidates = request.Candidates.Select(c => new { candidate = c.Candidate, sdpMid = c.SdpMid, sdpMLineIndex = c.SdpMLineIndex })
        });
    }

    public async Task EndAsync(string id, EndCallDto request, CancellationToken ct)
    {
        if (!live.Calls.TryGetValue(id, out var call) || call.CallerAccountId != actor.AccountId && call.CalleeAccountId != actor.AccountId)
            throw Missing();
        if (!live.Calls.TryRemove(id, out _)) return;
        foreach (var account in new[] { call.CallerAccountId, call.CalleeAccountId })
            live.Publish(account, new { type = "call-end", callId = id, reason = request.Reason });
        if (!call.Answered && call.CallerAccountId == actor.AccountId && request.Reason is "Cancelled" or "NoAnswer")
        {
            await MissedAsync(call.ParishId, call.ConversationId, call.Video, ct);
            if (call.Pushed)
                await PushToCalleeAsync(call, ringing: false, ct); // the ringing notice becomes a quiet "missed call"
        }
    }

    // The unanswered call stays in the chat, from the caller, like any message (with its notice).
    private Task MissedAsync(string parish, string conversation, bool video, CancellationToken ct)
        => inbox.PostAsync(parish, conversation, new PostInboxMessageDto { OperationId = Guid.NewGuid(), Body = video ? "Missed video call" : "Missed voice call" }, ct);
}
