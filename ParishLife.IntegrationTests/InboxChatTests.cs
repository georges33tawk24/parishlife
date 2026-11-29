// Purpose: verifies the chat-app behaviour of the parish inbox through real local services and storage: one chat per person, the delivered
// and read ticks, voice notes (checked by content, private to the conversation) and voice/video calls (one person, rung only where online).
// Main tests: A_second_message_to_the_same_person_joins_their_chat, Ticks_follow_the_other_side, Voice_notes_are_checked_and_private,
// Calls_ring_one_person_and_leave_a_missed_call.

using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.DTOs.Communications;
using ParishLife.Api.DTOs.Ministries;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.DTOs.People;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Communications;
using ParishLife.Api.Services.Ministries;
using ParishLife.Api.Services.Organizations;
using ParishLife.Api.Services.People;
using ParishLife.IntegrationTests.Support;
using ParishLife.Tests.Support;
using Xunit;

namespace ParishLife.IntegrationTests;

public class InboxChatTests
{
    private sealed record Setup(LocalBackendFixture F, StaffAppointmentScenario Staff, string Appointment, string Office)
    {
        public InboxService Inbox => F.Services.GetRequiredService<InboxService>();
        public CallService Calls => F.Services.GetRequiredService<CallService>();
        public LiveHub Live => F.Services.GetRequiredService<LiveHub>();
        public string Parish => Staff.Parish;
    }

    // A minimal WebM (EBML) header is enough for the content check; the API never decodes audio.
    private static readonly byte[] Webm = [0x1A, 0x45, 0xDF, 0xA3, 0x9F, 0x42, 0x86, 0x81, 0x01];

    [Fact]
    public async Task A_second_message_to_the_same_person_joins_their_chat()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        var member = await LinkedMemberAsync(x);

        f.As(member, mfa: false);
        var first = await x.Inbox.StartAsync(x.Parish, Start(null, "Hello father\nsecond line"), default);
        Assert.Equal("Hello father", first.Subject); // no subject: the first line names the chat
        var again = await x.Inbox.StartAsync(x.Parish, Start("Another topic", "Me again"), default);
        Assert.Equal(first.Id, again.Id);
        Assert.Single(await x.Inbox.ListAsync(x.Parish, default));
        Assert.Equal(2, (await x.Inbox.MessagesAsync(x.Parish, first.Id, default)).Count);

        f.As(x.Office);
        var direct = await x.Inbox.StartAsync(x.Parish, Start("Registration", "Hi", member), default);
        var start = Start("Registration", "Following up", member);
        var joined = await x.Inbox.StartAsync(x.Parish, start, default);
        Assert.Equal(direct.Id, joined.Id);
        Assert.Equal(direct.Id, (await x.Inbox.StartAsync(x.Parish, start, default)).Id); // the same operation replays
        Assert.Equal(2, (await x.Inbox.MessagesAsync(x.Parish, direct.Id, default)).Count);

        // Archived on one side, a new message brings the chat back for that participant.
        f.As(member, mfa: false);
        Assert.True((await x.Inbox.ArchiveAsync(x.Parish, direct.Id, true, default)).Archived);
        f.As(x.Office);
        await x.Inbox.PostAsync(x.Parish, direct.Id, new PostInboxMessageDto { OperationId = Guid.NewGuid(), Body = "Are you there?" }, default);
        f.As(member, mfa: false);
        Assert.False((await x.Inbox.ListAsync(x.Parish, default)).Single(c => c.Id == direct.Id).Archived);
    }

    [Fact]
    public async Task Ticks_follow_the_other_side()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        var member = await LinkedMemberAsync(x);

        f.As(x.Office);
        var chat = await x.Inbox.StartAsync(x.Parish, Start(null, "Your certificate is ready", member), default);
        var sent = Assert.Single(await x.Inbox.MessagesAsync(x.Parish, chat.Id, default));
        Assert.Equal((false, false), (sent.Delivered, sent.Read));

        f.Clock.Now = f.Clock.Now.AddMinutes(1);
        f.As(member, mfa: false);
        Assert.Single(await x.Inbox.ListAsync(x.Parish, default)); // the member's list showed it
        f.As(x.Office);
        Assert.Equal((true, false), (Assert.Single(await x.Inbox.MessagesAsync(x.Parish, chat.Id, default)).Delivered,
            Assert.Single(await x.Inbox.MessagesAsync(x.Parish, chat.Id, default)).Read));

        f.Clock.Now = f.Clock.Now.AddMinutes(1);
        f.As(member, mfa: false);
        var seenByMember = Assert.Single(await x.Inbox.MessagesAsync(x.Parish, chat.Id, default));
        Assert.Null(seenByMember.Read); // ticks are only on one's own messages
        f.As(x.Office);
        Assert.True(Assert.Single(await x.Inbox.MessagesAsync(x.Parish, chat.Id, default)).Read);

        // A member writing to the office: read once office staff open it.
        f.As(member, mfa: false);
        var office = await x.Inbox.StartAsync(x.Parish, Start(null, "Question for the office"), default);
        Assert.False(Assert.Single(await x.Inbox.MessagesAsync(x.Parish, office.Id, default)).Read);
        f.Clock.Now = f.Clock.Now.AddMinutes(1);
        f.As(x.Office);
        await x.Inbox.MessagesAsync(x.Parish, office.Id, default);
        f.As(member, mfa: false);
        Assert.True(Assert.Single(await x.Inbox.MessagesAsync(x.Parish, office.Id, default)).Read);
    }

    [Fact]
    public async Task Voice_notes_are_checked_and_private()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        var member = await LinkedMemberAsync(x);
        var stranger = await f.CreateVerifiedMemberAsync();

        f.As(member, mfa: false);
        var chat = await x.Inbox.StartAsync(x.Parish, Start(null, "Hello"), default);
        await Assert.ThrowsAsync<DomainException>(() => x.Inbox.PostVoiceAsync(x.Parish, chat.Id, Guid.NewGuid(), "%PDF-1.7"u8.ToArray(), 4, default));
        await Assert.ThrowsAsync<DomainException>(() => x.Inbox.PostVoiceAsync(x.Parish, chat.Id, Guid.NewGuid(), Webm, 0, default));
        var operation = Guid.NewGuid();
        var voice = await x.Inbox.PostVoiceAsync(x.Parish, chat.Id, operation, Webm, 7, default);
        Assert.Equal((7, "audio/webm", InboxService.VoiceBody), (voice.VoiceSeconds, voice.VoiceType, voice.Body));
        Assert.Equal(voice.Id, (await x.Inbox.PostVoiceAsync(x.Parish, chat.Id, operation, Webm, 7, default)).Id);
        // what storage holds is encrypted: not the audio, and not a copy of it
        var saved = (await f.Services.GetRequiredService<IRecordTransactions>()
            .ReadAsync<InboxMessage>(RecordScopes.Parish(x.Parish), "inboxMessage:" + voice.Id, default))!.Value.Voice!;
        var stored = (await f.Services.GetRequiredService<IEvidenceStore>().OpenAsync(saved.StoragePath, default))!;
        Assert.False(stored.AsSpan().IndexOf(Webm) >= 0);

        f.As(x.Office);
        var (content, type) = await x.Inbox.VoiceAsync(x.Parish, chat.Id, voice.Id, default);
        Assert.Equal(Webm, content);
        Assert.Equal("audio/webm", type);
        Assert.Equal(7, (await x.Inbox.MessagesAsync(x.Parish, chat.Id, default)).Single(m => m.Id == voice.Id).VoiceSeconds);

        f.As(stranger, mfa: false);
        await Assert.ThrowsAsync<DomainException>(() => x.Inbox.VoiceAsync(x.Parish, chat.Id, voice.Id, default));
    }

    [Fact]
    public async Task A_self_hosted_turn_server_gets_day_long_credentials_signed_with_its_secret()
    {
        var clock = new ScenarioClock();
        IConfiguration Settings(params (string Key, string Value)[] pairs) =>
            new ConfigurationBuilder().AddInMemoryCollection(pairs.ToDictionary(p => p.Key, p => (string?)p.Value)).Build();
        var turn = Settings(("Calls:TurnUrls:0", "turns:turn.example.org:5349"), ("Calls:TurnSecret", "test-shared-secret"));
        var calls = new CallService(null!, null!, null!, clock, turn, null!, null!, NullLogger<CallService>.Instance);

        var server = Assert.Single((await calls.SettingsAsync(default)).IceServers);
        Assert.Equal(["turns:turn.example.org:5349"], server.Urls);
        Assert.Equal(clock.GetUtcNow().AddDays(1).ToUnixTimeSeconds().ToString(), server.Username);
        Assert.Equal(Convert.ToBase64String(System.Security.Cryptography.HMACSHA1.HashData("test-shared-secret"u8, System.Text.Encoding.UTF8.GetBytes(server.Username!))),
            server.Credential);
        Assert.Null(CallService.ConfigurationProblem(turn));
        Assert.NotNull(CallService.ConfigurationProblem(Settings(("Calls:TurnUrls:0", "turns:turn.example.org:5349"))));
        Assert.NotNull(CallService.ConfigurationProblem(Settings(("Calls:TurnSecret", "test-shared-secret"))));
        Assert.NotNull(CallService.ConfigurationProblem(Settings(("Calls:TurnUrls:0", "https://turn.example.org"), ("Calls:TurnSecret", "s"))));
    }

    // Cloudflare's relay: the API asks for short-lived credentials with the key's token (never sent on), keeps the TURN addresses without
    // port 53 and reuses them for an hour. The answer below has the shape Cloudflare documents; no request leaves the test.
    [Fact]
    public async Task Cloudflare_relay_credentials_are_asked_for_with_the_token_and_reused()
    {
        var clock = new ScenarioClock();
        var settings = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Calls:CloudflareTurnKeyId"] = "key-123", ["Calls:CloudflareTurnToken"] = "test-token"
        }).Build();
        var asked = new List<(string Url, string? Auth, string Body)>();
        const string answer =
            "{\"iceServers\":[{\"urls\":[\"stun:stun.cloudflare.com:3478\",\"stun:stun.cloudflare.com:53\"]},"
            + "{\"urls\":[\"turn:turn.cloudflare.com:3478?transport=udp\",\"turn:turn.cloudflare.com:53?transport=udp\",\"turns:turn.cloudflare.com:443?transport=tcp\"],"
            + "\"username\":\"u-1\",\"credential\":\"c-1\"}]}";
        var cloudflare = new Answering(async request =>
        {
            asked.Add((request.RequestUri!.ToString(), request.Headers.Authorization?.ToString(), await request.Content!.ReadAsStringAsync()));
            return new HttpResponseMessage(System.Net.HttpStatusCode.Created)
            {
                Content = new StringContent(answer, System.Text.Encoding.UTF8, "application/json")
            };
        });
        var calls = new CallService(null!, null!, null!, clock, settings, null!, new OneClient(cloudflare), NullLogger<CallService>.Instance);

        var server = Assert.Single((await calls.SettingsAsync(default)).IceServers);
        Assert.Equal(["turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:443?transport=tcp"], server.Urls);
        Assert.Equal(("u-1", "c-1"), (server.Username, server.Credential));
        var (url, auth, body) = Assert.Single(asked);
        Assert.Equal("https://rtc.live.cloudflare.com/v1/turn/keys/key-123/credentials/generate-ice-servers", url);
        Assert.Equal("Bearer test-token", auth);
        Assert.Contains("\"ttl\":28800", body);
        await calls.SettingsAsync(default);
        Assert.Single(asked); // reused within the hour
        Assert.NotNull(CallService.ConfigurationProblem(new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["Calls:CloudflareTurnKeyId"] = "key-123" }).Build()));
    }

    private sealed class Answering(Func<HttpRequestMessage, Task<HttpResponseMessage>> answer) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => answer(request);
    }

    private sealed class OneClient(HttpMessageHandler handler) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(handler, disposeHandler: false);
    }

    [Fact]
    public async Task Calls_ring_one_person_and_leave_a_missed_call()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        var member = await LinkedMemberAsync(x);

        f.As(member, mfa: false);
        // Without an Azure relay configured, the browser gets the STUN servers only (no credentials).
        Assert.All((await x.Calls.SettingsAsync(default)).IceServers, server =>
        {
            Assert.All(server.Urls, url => Assert.StartsWith("stun:", url));
            Assert.Null(server.Credential);
        });
        var office = await x.Inbox.StartAsync(x.Parish, Start(null, "Hello office"), default);
        await Assert.ThrowsAsync<DomainException>(() => x.Calls.PlaceAsync(x.Parish, office.Id, new PlaceCallDto { Sdp = "v=0" }, default));

        f.As(x.Office);
        var chat = await x.Inbox.StartAsync(x.Parish, Start(null, "Hi", member), default);
        f.Clock.Now = f.Clock.Now.AddMinutes(1); // after the greeting
        var offline = await x.Calls.PlaceAsync(x.Parish, chat.Id, new PlaceCallDto { Sdp = "v=0" }, default);
        Assert.False(offline.Ringing);
        Assert.Equal("Missed voice call", (await x.Inbox.MessagesAsync(x.Parish, chat.Id, default)).Last().Body);

        var (tab, events) = x.Live.Subscribe(member);
        var call = await x.Calls.PlaceAsync(x.Parish, chat.Id, new PlaceCallDto { Video = true, Sdp = "v=0 offer" }, default);
        Assert.True(call.Ringing);
        var ring = await events.ReadAsync();
        Assert.Contains("\"type\":\"call\"", ring);
        Assert.Contains("\"video\":true", ring);
        // trickle ICE: the caller's candidates reach the callee as they are found; nobody else may send any
        var found = new CallCandidatesDto { Candidates = [new CallCandidateDto { Candidate = "candidate:1 1 udp 2122260223 192.0.2.1 54321 typ host", SdpMid = "0", SdpMLineIndex = 0 }] };
        x.Calls.Candidates(call.Id, found);
        var trickled = await events.ReadAsync();
        Assert.Contains("\"type\":\"call-candidate\"", trickled);
        Assert.Contains("192.0.2.1 54321", trickled);
        var stranger = await f.CreateVerifiedMemberAsync();
        f.As(stranger, mfa: false);
        Assert.Throws<DomainException>(() => x.Calls.Candidates(call.Id, found));
        f.As(x.Office);

        // Only the callee answers; then either side ends it and nothing is stored about an answered call.
        Assert.Throws<DomainException>(() => x.Calls.Answer(call.Id, new AnswerCallDto { Sdp = "v=0 answer" }));
        f.As(member, mfa: false);
        x.Calls.Answer(call.Id, new AnswerCallDto { Sdp = "v=0 answer" });
        await x.Calls.EndAsync(call.Id, new EndCallDto { Reason = "Ended" }, default);
        Assert.Empty(x.Live.Calls);
        Assert.Equal("Missed voice call", (await x.Inbox.MessagesAsync(x.Parish, chat.Id, default)).Last().Body);
        x.Live.Unsubscribe(member, tab);
    }

    private static async Task<Setup> CreateAsync(LocalBackendFixture f)
    {
        var staff = await StaffAppointmentScenario.CreateAsync(f);
        await staff.ActivateOfficeAsync(["core", "office", "requests"]);
        var appointment = await staff.AcceptAsync(await staff.InviteAsync(f.Other, allows: [Permissions.PeopleRead, Permissions.PeopleWrite]));
        var office = await f.CreateVerifiedStaffAsync();
        f.As(f.FirstAdmin);
        await f.Services.GetRequiredService<ParishService>().GrantAsync(staff.Parish, new GrantAccessDto
        {
            OperationId = Guid.NewGuid(), Version = (await staff.Parishes.GetAsync(staff.Parish, default))!.Version,
            AccountId = Guid.Parse(office), Allows = [Permissions.CommunicationsManage, Permissions.RequestsManage], StartsAt = f.Clock.Now
        }, default);
        return new Setup(f, staff, appointment.Id, office);
    }

    private static async Task<string> LinkedMemberAsync(Setup x)
    {
        var account = await x.F.CreateVerifiedMemberAsync();
        x.F.AsAppointment(x.F.Other, x.Appointment);
        var person = await x.F.Services.GetRequiredService<PeopleService>().CreateAsync(x.Parish, new CreatePersonDto
        {
            OperationId = Guid.NewGuid(), GivenName = "Isolated", FamilyName = "Parishioner", BirthDate = new DateOnly(1980, 1, 1)
        }, default);
        await x.F.Services.GetRequiredService<MinistryPersonLinkService>().LinkAsync(x.Parish, new LinkMinistryPersonDto
        {
            OperationId = Guid.NewGuid(), AccountId = Guid.Parse(account), PersonId = Guid.Parse(person.Id), EvidenceReference = "Isolated reviewed identity"
        }, default);
        return account;
    }

    private static StartConversationDto Start(string? subject, string body, string? recipient = null) => new()
    {
        OperationId = Guid.NewGuid(), Subject = subject, Body = body, RecipientAccountId = recipient is null ? null : Guid.Parse(recipient)
    };
}
