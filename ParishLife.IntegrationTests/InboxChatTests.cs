// Purpose: verifies the chat-app behaviour of the parish inbox through real local services and storage: one chat per person, the delivered
// and read ticks, voice notes (checked by content, private to the conversation) and voice/video calls (one person, rung only where online,
// and only the kinds the parish allows).
// Main tests: A_second_message_to_the_same_person_joins_their_chat, Ticks_follow_the_other_side, Voice_notes_are_checked_and_private,
// Calls_ring_one_person_and_leave_a_missed_call, A_parish_can_turn_video_and_voice_calls_off.

using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using ParishLife.Api.Configuration;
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

    // Opening a chat marks it read and tells the other side once; opening it again with nothing new does neither (owner, 29 November
    // 2026: two open chats re-read each other endlessly, the inbox hung on "Loading messages…" and sends timed out).
    [Fact]
    public async Task Opening_a_chat_again_with_nothing_new_tells_nobody()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        var member = await LinkedMemberAsync(x);
        f.As(member, mfa: false);
        var chat = await x.Inbox.StartAsync(x.Parish, Start(null, "Hello office"), default);

        var (tab, events) = x.Live.Subscribe(member);
        f.As(x.Office);
        await x.Inbox.MessagesAsync(x.Parish, chat.Id, default);
        Assert.Contains("\"type\":\"inbox-read\"", await events.ReadAsync()); // the member's tick turns to read
        await x.Inbox.MessagesAsync(x.Parish, chat.Id, default);
        await x.Inbox.MessagesAsync(x.Parish, chat.Id, default);
        Assert.False(events.TryRead(out _)); // nothing new: no write, no event
        x.Live.Unsubscribe(member, tab);
    }

    // Photos, videos and documents in a chat (owner, 29 November 2026): checked by their bytes (a web page is refused even when named
    // .png), stored encrypted, readable by the conversation and nobody else; documents keep their name for the download.
    [Fact]
    public async Task Attachments_are_checked_encrypted_and_private()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        var member = await LinkedMemberAsync(x);
        var stranger = await f.CreateVerifiedMemberAsync();
        f.As(member, mfa: false);
        var chat = await x.Inbox.StartAsync(x.Parish, Start(null, "Hello"), default);
        byte[] png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4, 5, 6, 7, 8];
        byte[] pdf = "%PDF-1.7 isolated"u8.ToArray();

        await Assert.ThrowsAsync<DomainException>(() =>
            x.Inbox.PostAttachmentAsync(x.Parish, chat.Id, Guid.NewGuid(), "<html><script>alert(1)</script></html>"u8.ToArray(), "photo.png", null, default));
        var photo = await x.Inbox.PostAttachmentAsync(x.Parish, chat.Id, Guid.NewGuid(), png, "IMG_1.png", "The hall", default);
        Assert.Equal(("Image", "image/png", "The hall"), (photo.AttachmentKind, photo.AttachmentType, photo.Body));
        var file = await x.Inbox.PostAttachmentAsync(x.Parish, chat.Id, Guid.NewGuid(), pdf, "certificate.pdf", null, default);
        Assert.Equal(("File", "certificate.pdf", "certificate.pdf"), (file.AttachmentKind, file.AttachmentName, file.Body));

        var saved = (await f.Services.GetRequiredService<IRecordTransactions>()
            .ReadAsync<InboxMessage>(RecordScopes.Parish(x.Parish), "inboxMessage:" + photo.Id, default))!.Value.Attachment!;
        var stored = (await f.Services.GetRequiredService<IEvidenceStore>().OpenAsync(saved.StoragePath, default))!;
        Assert.False(stored.AsSpan().IndexOf(png) >= 0);

        f.As(x.Office);
        var (content, type, kind, name) = await x.Inbox.AttachmentAsync(x.Parish, chat.Id, file.Id, default);
        Assert.Equal(pdf, content);
        Assert.Equal(("application/pdf", "File", "certificate.pdf"), (type, kind, name));

        f.As(stranger, mfa: false);
        await Assert.ThrowsAsync<DomainException>(() => x.Inbox.AttachmentAsync(x.Parish, chat.Id, photo.Id, default));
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
        var calls = new CallService(null!, null!, null!, clock, turn, null!, null!, null!, null!, NullLogger<CallService>.Instance, null!);

        var server = Assert.Single((await calls.SettingsAsync(default)).IceServers);
        Assert.Equal(["turns:turn.example.org:5349"], server.Urls);
        Assert.Equal(clock.GetUtcNow().AddDays(1).ToUnixTimeSeconds().ToString(), server.Username);
        Assert.Equal(Convert.ToBase64String(System.Security.Cryptography.HMACSHA1.HashData("test-shared-secret"u8, System.Text.Encoding.UTF8.GetBytes(server.Username!))),
            server.Credential);
        Assert.Null(CallsOptions.From(turn).ConfigurationProblem());
        Assert.NotNull(CallsOptions.From(Settings(("Calls:TurnUrls:0", "turns:turn.example.org:5349"))).ConfigurationProblem());
        Assert.NotNull(CallsOptions.From(Settings(("Calls:TurnSecret", "test-shared-secret"))).ConfigurationProblem());
        Assert.NotNull(CallsOptions.From(Settings(("Calls:TurnUrls:0", "https://turn.example.org"), ("Calls:TurnSecret", "s"))).ConfigurationProblem());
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
        var calls = new CallService(null!, null!, null!, clock, settings, new OneClient(cloudflare), null!, null!, null!, NullLogger<CallService>.Instance, null!);

        var server = Assert.Single((await calls.SettingsAsync(default)).IceServers);
        Assert.Equal(["turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:443?transport=tcp"], server.Urls);
        Assert.Equal(("u-1", "c-1"), (server.Username, server.Credential));
        var (url, auth, body) = Assert.Single(asked);
        Assert.Equal("https://rtc.live.cloudflare.com/v1/turn/keys/key-123/credentials/generate-ice-servers", url);
        Assert.Equal("Bearer test-token", auth);
        Assert.Contains("\"ttl\":28800", body);
        await calls.SettingsAsync(default);
        Assert.Single(asked); // reused within the hour
        Assert.NotNull(CallsOptions.From(new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["Calls:CloudflareTurnKeyId"] = "key-123" }).Build()).ConfigurationProblem());
    }

    private sealed class Answering(Func<HttpRequestMessage, Task<HttpResponseMessage>> answer) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => answer(request);
    }

    private sealed class OneClient(HttpMessageHandler handler) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(handler, disposeHandler: false);
    }

    // ParishLife closed on every device of the person called: their phone is rung through push (one minute to live, high urgency), the
    // call waits, and the tab they open gets the ring and the caller's candidates; unanswered, the notice becomes a quiet missed call.
    [Fact]
    public async Task A_call_to_someone_with_ParishLife_closed_rings_their_phone_and_waits_for_the_tab_they_open()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        var member = await LinkedMemberAsync(x);
        using (var browser = System.Security.Cryptography.ECDiffieHellman.Create(System.Security.Cryptography.ECCurve.NamedCurves.nistP256))
        {
            var q = browser.ExportParameters(false).Q;
            var device = new PushDevice
            {
                Id = "phone", Endpoint = "https://fcm.googleapis.com/fcm/send/isolated-phone",
                P256dh = System.Buffers.Text.Base64Url.EncodeToString([0x04, .. q.X!, .. q.Y!]),
                Auth = System.Buffers.Text.Base64Url.EncodeToString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(16)),
                CreatedAt = f.Clock.GetUtcNow()
            };
            await f.Services.GetRequiredService<IRecordTransactions>().CommitAsync(new RecordScope { Area = ParishLife.Api.Models.Enums.RecordArea.Account, OwnerId = member },
                Operation.Create(Guid.NewGuid(), member, new { Kind = "test.push_device" }, f.Clock), "test.push_device", device.Id,
                [RecordChange.Create("pushDevice:" + device.Id, "pushDevice", device)], new CommandResult { Id = device.Id, Status = "Saved" }, default);
        }
        f.As(x.Office);
        var chat = await x.Inbox.StartAsync(x.Parish, Start(null, "Hi", member), default);
        var pushes = new List<HttpRequestMessage>();
        using var vapid = System.Security.Cryptography.ECDsa.Create(System.Security.Cryptography.ECCurve.NamedCurves.nistP256);
        var keys = vapid.ExportParameters(true);
        var sender = new WebPushSender(new OneClient(new Answering(request =>
            {
                pushes.Add(request);
                return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.Created));
            })),
            Microsoft.Extensions.Options.Options.Create(new ParishLife.Api.Configuration.WebPushOptions
            {
                PublicKey = System.Buffers.Text.Base64Url.EncodeToString([0x04, .. keys.Q.X!, .. keys.Q.Y!]),
                PrivateKey = System.Buffers.Text.Base64Url.EncodeToString(keys.D!)
            }), f.Clock, NullLogger<WebPushSender>.Instance);
        var calls = new CallService(x.Inbox, x.Live, f.Services.GetRequiredService<ParishLife.Api.Interfaces.Services.Common.ICurrentActor>(), f.Clock,
            new ConfigurationBuilder().Build(), null!, f.Services.GetRequiredService<DeliveryService>(), sender,
            f.Services.GetRequiredService<Microsoft.AspNetCore.Identity.IUserStore<ParishLife.Api.Identity.ParishUser>>(), NullLogger<CallService>.Instance,
            f.Services.GetRequiredService<ParishCallSettingsService>());

        Assert.False(x.Live.Online(member));
        var call = await calls.PlaceAsync(x.Parish, chat.Id, new PlaceCallDto { Sdp = "v=0 offer" }, default);
        Assert.True(call.Ringing && call.Pushed);
        var ring = Assert.Single(pushes);
        Assert.Equal("60", Assert.Single(ring.Headers.GetValues("TTL")));
        Assert.Equal("high", Assert.Single(ring.Headers.GetValues("Urgency")));

        calls.Candidates(call.Id, new CallCandidatesDto { Candidates = [new CallCandidateDto { Candidate = "candidate:1 1 udp 1 192.0.2.7 4000 typ host", SdpMid = "0" }] });
        var waiting = System.Text.Json.JsonSerializer.Serialize(calls.Pending(member));
        Assert.Contains("\"type\":\"call\"", waiting);
        Assert.Contains("v=0 offer", waiting);
        Assert.Contains("192.0.2.7 4000", waiting);
        Assert.Empty(calls.Pending(x.Office)); // only the person called

        await calls.EndAsync(call.Id, new EndCallDto { Reason = "NoAnswer" }, default);
        Assert.Equal(2, pushes.Count); // the ringing notice is replaced by "missed call"
        Assert.Equal("normal", Assert.Single(pushes[1].Headers.GetValues("Urgency")));
        Assert.Empty(calls.Pending(member));
        Assert.Contains((await x.Inbox.MessagesAsync(x.Parish, chat.Id, default)), m => m.Body == "Missed voice call");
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

    [Fact]
    public async Task A_parish_can_turn_video_and_voice_calls_off()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        var member = await LinkedMemberAsync(x);
        var switches = f.Services.GetRequiredService<ParishCallSettingsService>();
        SetParishCallSettingsDto Set(string version, bool video, bool voice) =>
            new() { OperationId = Guid.NewGuid(), Version = version, VideoCalls = video, VoiceCalls = voice };

        f.As(x.Office);
        var chat = await x.Inbox.StartAsync(x.Parish, Start(null, "Hi", member), default);
        var seen = await switches.ForConversationAsync(x.Parish, chat.Id, default);
        Assert.True(seen.VideoCalls && seen.VoiceCalls); // never set: both allowed, as before
        // the office manages communications, not the parish's settings
        await Assert.ThrowsAsync<DomainException>(() => switches.GetAsync(x.Parish, default));
        await Assert.ThrowsAsync<DomainException>(() => switches.SetAsync(x.Parish, Set("", false, true), default));

        f.As(f.FirstAdmin);
        var defaults = await switches.GetAsync(x.Parish, default);
        Assert.Null(defaults.Value.UpdatedAt);
        var videoOff = await switches.SetAsync(x.Parish, Set(defaults.Version, false, true), default);
        Assert.False(videoOff.Value.VideoCalls);
        Assert.True(videoOff.Value.VoiceCalls);

        f.As(x.Office);
        var refused = await Assert.ThrowsAsync<DomainException>(() =>
            x.Calls.PlaceAsync(x.Parish, chat.Id, new PlaceCallDto { Video = true, Sdp = "v=0" }, default));
        Assert.Equal("calls_disabled", refused.Code);
        Assert.Equal("Video calls are turned off in this parish.", refused.Message);
        Assert.Empty(x.Live.Calls); // nothing rang
        Assert.False((await x.Calls.PlaceAsync(x.Parish, chat.Id, new PlaceCallDto { Sdp = "v=0" }, default)).Ringing); // voice still goes

        f.As(f.FirstAdmin);
        var bothOff = await switches.SetAsync(x.Parish, Set(videoOff.Version, false, false), default);
        Assert.NotEqual(videoOff.Version, bothOff.Version);
        var stale = await Assert.ThrowsAsync<DomainException>(() => switches.SetAsync(x.Parish, Set(videoOff.Version, true, true), default));
        Assert.Equal("write_conflict", stale.Code);

        f.As(x.Office);
        var voice = await Assert.ThrowsAsync<DomainException>(() => x.Calls.PlaceAsync(x.Parish, chat.Id, new PlaceCallDto { Sdp = "v=0" }, default));
        Assert.Equal("Voice calls are turned off in this parish.", voice.Message);
        f.As(member, mfa: false);
        Assert.False((await switches.ForConversationAsync(x.Parish, chat.Id, default)).VoiceCalls); // the member's call buttons follow them
        var stranger = await f.CreateVerifiedMemberAsync();
        f.As(stranger, mfa: false);
        await Assert.ThrowsAsync<DomainException>(() => switches.ForConversationAsync(x.Parish, chat.Id, default));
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
