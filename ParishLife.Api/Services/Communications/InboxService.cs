// Purpose: runs inbox conversations: members with the parish office, office staff directly with linked parishioners, and, outside every
// church, super admins with each other (AdministrationInbox).
// Main functions: StartAsync (office, or direct by account or by a person the office may read; a chat with the same people is reused, one chat
// per person), ListAsync (also marks what this account's list showed: the delivered tick), MessagesAsync (marks read; the caller's own
// messages carry Delivered/Read), PostAsync, PostVoiceAsync and VoiceAsync (voice notes, audio checked by content and stored privately, encrypted with the API key ring),
// ArchiveAsync, DeleteAsync (a super admin only: hides the chat from everyone, keeps it stored), NotificationOutcomeAsync, MessageNotificationOutcomeAsync and internal AccessibleAsync and RequireReachableAsync; helpers check participation or office
// capacity, keep per-participant read/archive state, stage required recipient notices with each message and push a live event (LiveHub). There is no searchable person directory,
// and sent messages are final; notice dispatch happens independently after the source commit.

using Microsoft.AspNetCore.DataProtection;
using ParishLife.Api.DTOs.Communications;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Interfaces.Services.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Accounts;
using ParishLife.Api.Services.Ministries;

namespace ParishLife.Api.Services.Communications;

public class InboxService(IRecordTransactions records, IParishAccess access, MinistryAccess own, NotificationService notifications,
    ICurrentActor actor, MfaAccountAccess proof, TimeProvider clock, NotificationOutcomeReader outcomes, IEvidenceStore store, LiveHub live,
    IDataProtectionProvider protection, IPlatformAccess platform)
{
    internal const long MaximumVoiceBytes = 5 * 1024 * 1024;
    internal const string VoiceBody = "Voice message";
    private static string Key(string id) => "conversation:" + id;
    private static string MemberKey(string conversation, string account) => "conversationMember:" + conversation + ":" + account;

    private async Task<bool> IsOfficeAsync(string parish, CancellationToken ct)
    {
        try
        {
            await proof.RequireMfaAsync(ct);
            await access.RequireAsync(parish, Permissions.CommunicationsManage, ct);
            return true;
        }
        catch (DomainException error) when (error.Kind is FailureKind.NotFound or FailureKind.Forbidden) { return false; }
    }

    // Only a current super admin, signed in with the authenticator and as themself; anyone else finds nothing there.
    private async Task RequireAdministrationAsync(CancellationToken ct)
    {
        if (!await platform.IsOperatorAsync(ct))
            throw DomainException.NotFound("conversation");
        await proof.RequireMfaAsync(ct);
    }

    // A super admin who lost that role could no longer read the chat: nothing is sent to them and they are not rung.
    internal async Task RequireReachableAsync(Conversation item, CancellationToken ct)
    {
        if (item.ParishId != AdministrationInbox.Id)
            return;
        foreach (var account in item.ParticipantAccountIds.Where(p => p != actor.AccountId))
            if (!await proof.IsEligibleOperatorAsync(account, ct))
                throw new DomainException("invalid_input", "This person cannot be reached as a super admin right now, so nothing was sent.");
    }

    public async Task<ConversationDto> StartAsync(string parish, StartConversationDto request, CancellationToken ct)
    {
        string[] participants;
        string kind;
        if (request.RecipientAccountId is not null && request.RecipientPersonId is not null)
            throw new DomainException("invalid_input", "Name the recipient by account or by person, not both.");
        if (parish == AdministrationInbox.Id)
        {
            await RequireAdministrationAsync(ct);
            var recipient = request.RecipientAccountId is { } chosen ? Guard.Id(chosen) : null;
            if (recipient is null || recipient == actor.AccountId || !await proof.IsEligibleOperatorAsync(recipient, ct))
                throw new DomainException("invalid_input", "Choose another super admin to write to.");
            participants = [actor.AccountId, recipient];
            kind = AdministrationInbox.Kind;
        }
        else if (request.RecipientAccountId is null && request.RecipientPersonId is null)
        {
            // Members write to the parish office; they never pick arbitrary people from a directory.
            await own.PersonalAsync(ct);
            await own.RootAsync(parish, ct);
            participants = [actor.AccountId];
            kind = "Office";
        }
        else
        {
            if (!await IsOfficeAsync(parish, ct))
                throw DomainException.NotFound("conversation");
            var recipient = request.RecipientAccountId is { } account ? Guard.Id(account) : await PersonAccountAsync(parish, Guard.Id(request.RecipientPersonId!.Value), ct);
            var link = await records.ReadAsync<PersonAccountLink>(RecordScopes.Parish(parish), "personAccountLink:" + recipient, ct);
            if (link?.Value.Active != true || link.Value.ParishId != parish || recipient == actor.AccountId)
                throw new DomainException("invalid_input", "Direct conversations are with a linked parishioner of this parish.");
            participants = [actor.AccountId, recipient];
            kind = "Direct";
        }
        var op = actor.CreateOperation(request.OperationId, request, clock, "conversation:v1:" + parish);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is { } prior)
        {
            var previous = (await ReadAsync(parish, prior.Id, ct)).Value;
            var replay = await ProjectAsync(parish, previous, ct);
            replay.NotificationOutcome = await outcomes.ReadAsync(parish, previous.NotificationWorkIds, ct);
            return replay;
        }
        var body = Guard.Text(request.Body, "Message", 10000);
        // One chat per person: the same people already have a chat here, so the message joins it.
        if (await SameChatAsync(parish, kind, participants, ct) is { } same)
        {
            await AppendAsync(parish, same, op, new InboxMessage { Body = body }, "inbox.message", ct, resultId: same.Value.Id); // a replay reads the conversation
            var joined = await ProjectAsync(parish, (await ReadAsync(parish, same.Value.Id, ct)).Value, ct);
            joined.NotificationOutcome = await outcomes.ReadAsync(parish, same.Value.NotificationWorkIds, ct);
            return joined;
        }
        var subject = string.IsNullOrWhiteSpace(request.Subject) ? FirstLine(body) : Guard.Text(request.Subject, "Subject", 300);
        var item = new Conversation
        {
            Id = op.Id, ParishId = parish, Kind = kind, Subject = subject, ParticipantAccountIds = participants,
            CreatedBy = actor.AccountId, CreatedAt = op.At, LastMessageAt = op.At
        };
        var message = new InboxMessage { Id = op.Id, ConversationId = item.Id, AuthorAccountId = actor.AccountId, Capacity = kind == "Direct" ? "Office" : "Self",
            Body = body, At = op.At };
        var changes = new List<RecordChange> { RecordChange.Create(Key(item.Id), "conversation", item), RecordChange.Create("inboxMessage:" + message.Id, "inboxMessage", message) };
        changes.AddRange(participants.Select(p => RecordChange.Create(MemberKey(item.Id, p), "conversationMember",
            new ConversationMember { ConversationId = item.Id, AccountId = p, LastReadAt = p == actor.AccountId ? op.At : null })));
        TrackNotices(parish, item, message, changes);
        await records.CommitAsync(RecordScopes.Parish(parish), op, "inbox.start", item.Id, changes, new CommandResult { Id = item.Id, Status = "Started" }, ct);
        await DispatchNoticesAsync(parish, item, message, ct);
        await PushAsync(parish, item, "inbox", ct);
        var result = await ProjectAsync(parish, item, ct);
        result.NotificationOutcome = await outcomes.ReadAsync(parish, item.NotificationWorkIds, ct);
        return result;
    }

    // Office staff who may read the people list write to a person they see there: the person's one active linked account in this parish.
    // Without people.read the person route is unavailable, so it reveals nothing about who holds an account.
    private async Task<string> PersonAccountAsync(string parish, string person, CancellationToken ct)
    {
        try
        {
            await access.RequireAsync(parish, Permissions.PeopleRead, ct);
            await access.RequireModuleAsync(parish, "office", ct);
        }
        catch (DomainException error) when (error.Kind is FailureKind.NotFound or FailureKind.Forbidden) { throw DomainException.NotFound("conversation"); }
        var links = (await records.CollectAsync<PersonAccountLink>(RecordScopes.Parish(parish), "personAccountLink", ct, 20, RecordConditions.Equal("personId", person)))
            .Select(r => r.Value).Where(l => l.Active && l.ParishId == parish && l.PersonId == person).Select(l => l.AccountId).Distinct(StringComparer.Ordinal).ToArray();
        return links.Length switch
        {
            1 => links[0],
            0 => throw new DomainException("invalid_input", "This person has no linked account in this parish, so nothing was sent."),
            _ => throw new DomainException("invalid_input", "This person has more than one linked account; nothing was sent. Resolve the links first.")
        };
    }

    public async Task<IReadOnlyList<ConversationDto>> ListAsync(string parish, CancellationToken ct)
    {
        if (parish == AdministrationInbox.Id) await RequireAdministrationAsync(ct);
        var office = await IsOfficeAsync(parish, ct);
        if (!office) await own.PersonalAsync(ct);
        var ids = (await records.CollectAsync<ConversationMember>(RecordScopes.Parish(parish), "conversationMember", ct, 2000, RecordConditions.Equal("accountId", actor.AccountId)))
            .Select(m => m.Value.ConversationId).ToHashSet(StringComparer.Ordinal);
        var result = new List<ConversationDto>();
        var listed = new HashSet<string>(StringComparer.Ordinal);
        var shown = new List<string>(); // this account's list now shows a newer message than it last did: the sender's delivered tick
        // each conversation and this account's state of it, read at once rather than one after another (the list took a second)
        var rows = await Task.WhenAll(ids.Select(async id =>
            (Id: id, Row: await records.ReadAsync<Conversation>(RecordScopes.Parish(parish), Key(id), ct), Member: await MemberAsync(parish, id, ct))));
        foreach (var (id, row, member) in rows)
            if (row is not null && row.Value.DeletedAt is null
                && row.Value.ParticipantAccountIds.Contains(actor.AccountId, StringComparer.Ordinal)
                && (row.Value.Kind != "Direct" || row.Value.CreatedBy != actor.AccountId || office))
            {
                listed.Add(id);
                result.Add(Project(row.Value, member));
                if (member?.SeenAt is not { } seen || seen < row.Value.LastMessageAt) shown.Add(id);
            }
        // The shared office inbox is visible to authorized office staff, each acting under their own account. Staff who opened a
        // member's Office conversation have a read-state row without being a participant, so only already-listed rows are skipped.
        if (office)
        {
            var more = (await records.CollectAsync<Conversation>(RecordScopes.Parish(parish), "conversation", ct, 2000, RecordConditions.Equal("kind", "Office")))
                .Where(row => !listed.Contains(row.Value.Id) && row.Value.DeletedAt is null).ToList();
            var states = await Task.WhenAll(more.Select(row => MemberAsync(parish, row.Value.Id, ct)));
            for (var i = 0; i < more.Count; i++)
            {
                result.Add(Project(more[i].Value, states[i]));
                if (states[i] is { } member && (member.SeenAt is not { } seen || seen < more[i].Value.LastMessageAt)) shown.Add(more[i].Value.Id);
            }
        }
        var now = clock.GetUtcNow();
        foreach (var id in shown) // writes one after another; usually none or one
            await SetMemberAsync(parish, id, m => m.SeenAt = now, ct);
        return result.OrderByDescending(c => c.LastMessageAt).ToArray();
    }

    public async Task<IReadOnlyList<InboxMessageDto>> MessagesAsync(string parish, string id, CancellationToken ct)
    {
        var item = await AccessibleAsync(parish, id, ct);
        var messages = await records.CollectAsync<InboxMessage>(RecordScopes.Parish(parish), "inboxMessage", ct, 2000, RecordConditions.Equal("conversationId", id));
        var now = clock.GetUtcNow();
        // Read only when something from the others is newer than this account last read (owner, 29 November 2026: with both sides
        // looking at the chat, every opening wrote a read state and told the other side, whose refresh did the same: an endless loop
        // that made the inbox slow and the sends time out).
        var newest = messages.Where(m => m.Value.AuthorAccountId != actor.AccountId).Select(m => (DateTimeOffset?)m.Value.At).Max();
        var mine = await MemberAsync(parish, item.Id, ct);
        if (newest is not null && (mine?.LastReadAt is not { } last || last < newest))
        {
            await SetMemberAsync(parish, item.Id, m => { m.LastReadAt = now; m.SeenAt = now; }, ct);
            await PushAsync(parish, item, "inbox-read", ct);
        }
        // The ticks on the caller's own messages come from the other side's state: the member for staff, the office staff who opened it for a
        // member writing to the office, the other participant in a direct chat. Opening implies the list showed it.
        var participant = item.ParticipantAccountIds.Contains(actor.AccountId, StringComparer.Ordinal);
        var others = (await records.CollectAsync<ConversationMember>(RecordScopes.Parish(parish), "conversationMember", ct, 2000, RecordConditions.Equal("conversationId", id)))
            .Select(r => r.Value)
            .Where(m => m.AccountId != actor.AccountId && m.ConversationId == id
                && item.ParticipantAccountIds.Contains(m.AccountId, StringComparer.Ordinal) != (item.Kind == "Office" && participant))
            .ToArray();
        var read = others.Max(m => m.LastReadAt);
        var seen = others.Select(m => m.SeenAt > m.LastReadAt || m.LastReadAt is null ? m.SeenAt : m.LastReadAt).Max();
        return messages.Select(m => m.Value).OrderBy(m => m.At).ThenBy(m => m.Id, StringComparer.Ordinal)
            .Select(m =>
            {
                var view = Project(m);
                if (m.AuthorAccountId == actor.AccountId)
                {
                    view.Read = read >= m.At;
                    view.Delivered = view.Read == true || seen >= m.At;
                }
                return view;
            }).ToArray();
    }

    public async Task<InboxMessageDto> PostAsync(string parish, string id, PostInboxMessageDto request, CancellationToken ct)
    {
        var row = await records.ReadAsync<Conversation>(RecordScopes.Parish(parish), Key(id), ct) ?? throw DomainException.NotFound("conversation");
        await AccessibleAsync(parish, id, ct);
        var op = actor.CreateOperation(request.OperationId, request, clock, "inbox-message:v1:" + id);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is { } prior)
            return await MessageViewAsync(parish, (await records.ReadAsync<InboxMessage>(RecordScopes.Parish(parish), "inboxMessage:" + prior.Id, ct))!.Value, ct);
        var message = await AppendAsync(parish, row, op, new InboxMessage { Body = Guard.Text(request.Body, "Message", 10000) }, "inbox.message", ct);
        return await MessageViewAsync(parish, message, ct);
    }

    // A voice note: the browser's recording (WebM/Ogg Opus, or MP4/AAC from Safari), checked by its content, stored privately before the
    // message commits, like evidence files. Seconds is the sender's own measure, shown on the player.
    public async Task<InboxMessageDto> PostVoiceAsync(string parish, string id, Guid operationId, byte[] content, int seconds, CancellationToken ct)
    {
        var row = await records.ReadAsync<Conversation>(RecordScopes.Parish(parish), Key(id), ct) ?? throw DomainException.NotFound("conversation");
        await AccessibleAsync(parish, id, ct);
        if (content.Length == 0 || content.Length > MaximumVoiceBytes)
            throw new DomainException("invalid_file", "A voice message must be between 1 byte and 5 MB.");
        if (seconds is < 1 or > 600)
            throw new DomainException("invalid_input", "A voice message lasts from 1 second to 10 minutes.");
        var type = DetectAudio(content) ?? throw new DomainException("invalid_file", "Record the voice message again; its audio format was not recognised.");
        var digest = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(content));
        var op = actor.CreateOperation(operationId, new { conversation = id, size = content.Length, digest, seconds }, clock, "inbox-voice:v1:" + id);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is { } prior)
            return await MessageViewAsync(parish, (await records.ReadAsync<InboxMessage>(RecordScopes.Parish(parish), "inboxMessage:" + prior.Id, ct))!.Value, ct);
        // ponytail: a fresh path per attempt, because encryption differs each time and stored objects never change; an attempt that
        // crashed before its message committed leaves one unreadable orphan, swept with the parish's other evidence if ever needed.
        var voice = new InboxVoice
        {
            StoragePath = parish + "/voice/" + op.Id + "-" + Guid.NewGuid().ToString("N"), ContentType = type, Size = content.Length,
            Sha256 = digest, Seconds = seconds
        };
        await store.PutAsync(voice.StoragePath, VoiceKey(parish).Protect(content), "application/octet-stream", ct);
        await AccessibleAsync(parish, id, ct); // still allowed after the upload
        var message = await AppendAsync(parish, row, op, new InboxMessage { Body = VoiceBody, Voice = voice }, "inbox.voice", ct);
        return await MessageViewAsync(parish, message, ct);
    }

    internal const long MaximumAttachmentBytes = 25 * 1024 * 1024;

    // A photo, video or document (owner, 29 November 2026), checked by its content: only these kinds pass, so nothing a browser would
    // run (HTML, SVG, scripts) is ever stored; documents are only downloaded. Encrypted like voice notes, stored before the message commits.
    public async Task<InboxMessageDto> PostAttachmentAsync(string parish, string id, Guid operationId, byte[] content, string fileName, string? caption,
        CancellationToken ct)
    {
        var row = await records.ReadAsync<Conversation>(RecordScopes.Parish(parish), Key(id), ct) ?? throw DomainException.NotFound("conversation");
        await AccessibleAsync(parish, id, ct);
        if (content.Length == 0 || content.Length > MaximumAttachmentBytes)
            throw new DomainException("invalid_file", "A file must be between 1 byte and 25 MB.");
        var (kind, type) = DetectAttachment(content, fileName) ?? throw new DomainException("invalid_file",
            "This kind of file cannot be sent. Send a photo, a video, a PDF or a Word, Excel or PowerPoint document.");
        var name = Path.GetFileName(Guard.Text(string.IsNullOrWhiteSpace(fileName) ? kind.ToLowerInvariant() : fileName, "File name", 200));
        var text = string.IsNullOrWhiteSpace(caption) ? kind switch { "Image" => "Photo", "Video" => "Video", _ => name } : Guard.Text(caption, "Message", 10000);
        var digest = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(content));
        var op = actor.CreateOperation(operationId, new { conversation = id, size = content.Length, digest, name, caption = text }, clock, "inbox-attachment:v1:" + id);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is { } prior)
            return await MessageViewAsync(parish, (await records.ReadAsync<InboxMessage>(RecordScopes.Parish(parish), "inboxMessage:" + prior.Id, ct))!.Value, ct);
        var attachment = new InboxAttachment
        {
            StoragePath = parish + "/attachment/" + op.Id + "-" + Guid.NewGuid().ToString("N"), Kind = kind, ContentType = type, FileName = name,
            Size = content.Length, Sha256 = digest
        };
        await store.PutAsync(attachment.StoragePath, AttachmentKey(parish).Protect(content), "application/octet-stream", ct);
        await AccessibleAsync(parish, id, ct); // still allowed after the upload
        var message = await AppendAsync(parish, row, op, new InboxMessage { Body = text, Attachment = attachment }, "inbox.attachment", ct);
        return await MessageViewAsync(parish, message, ct);
    }

    public async Task<(byte[] Content, string ContentType, string Kind, string FileName)> AttachmentAsync(string parish, string conversation, string id, CancellationToken ct)
    {
        await AccessibleAsync(parish, conversation, ct);
        var row = await records.ReadAsync<InboxMessage>(RecordScopes.Parish(parish), "inboxMessage:" + id, ct);
        if (row?.Value is not { Attachment: { } file } message || message.Id != id || message.ConversationId != conversation) throw DomainException.NotFound("conversation");
        var stored = await store.OpenAsync(file.StoragePath, ct) ?? throw DomainException.NotFound("conversation");
        byte[] content;
        try { content = AttachmentKey(parish).Unprotect(stored); }
        catch (System.Security.Cryptography.CryptographicException) { content = []; }
        if (content.Length != file.Size || !string.Equals(Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(content)), file.Sha256, StringComparison.Ordinal))
            throw new DomainException("evidence_integrity_unavailable", "The stored file failed its integrity check.", FailureKind.Unavailable);
        return (content, file.ContentType, file.Kind, file.FileName);
    }

    private IDataProtector AttachmentKey(string parish) => protection.CreateProtector("ParishLife.InboxAttachment.v1", parish);

    // (kind, content type) by the file's own bytes; Office documents are ZIP packages named .docx/.xlsx/.pptx, legacy ones OLE files.
    internal static (string Kind, string Type)? DetectAttachment(byte[] c, string? name)
    {
        bool At(int offset, params byte[] bytes) => c.Length >= offset + bytes.Length && c.AsSpan(offset, bytes.Length).SequenceEqual(bytes);
        var ext = Path.GetExtension(name ?? "").ToLowerInvariant();
        if (At(0, 0xFF, 0xD8, 0xFF)) return ("Image", "image/jpeg");
        if (At(0, 0x89, 0x50, 0x4E, 0x47)) return ("Image", "image/png");
        if (At(0, (byte)'G', (byte)'I', (byte)'F', (byte)'8')) return ("Image", "image/gif");
        if (At(0, (byte)'R', (byte)'I', (byte)'F', (byte)'F') && At(8, (byte)'W', (byte)'E', (byte)'B', (byte)'P')) return ("Image", "image/webp");
        if (At(4, (byte)'f', (byte)'t', (byte)'y', (byte)'p'))
        {
            var brand = c.Length >= 12 ? System.Text.Encoding.ASCII.GetString(c, 8, 4) : "";
            if (brand is "heic" or "heix" or "mif1" or "msf1") return ("File", "application/octet-stream"); // most browsers cannot show HEIC
            return brand == "qt  " ? ("Video", "video/quicktime") : ("Video", "video/mp4");
        }
        if (At(0, 0x1A, 0x45, 0xDF, 0xA3)) return ("Video", "video/webm");
        if (At(0, (byte)'%', (byte)'P', (byte)'D', (byte)'F')) return ("File", "application/pdf");
        if (At(0, (byte)'P', (byte)'K', 0x03, 0x04) && ext is ".docx" or ".xlsx" or ".pptx") return ("File", "application/octet-stream");
        if (At(0, 0xD0, 0xCF, 0x11, 0xE0) && ext is ".doc" or ".xls" or ".ppt") return ("File", "application/octet-stream");
        return null;
    }

    // Voice notes are encrypted with the API's own key ring (Key Vault-wrapped when hosted) and bound to their parish, whatever the storage.
    private IDataProtector VoiceKey(string parish) => protection.CreateProtector("ParishLife.InboxVoice.v1", parish);

    public async Task<(byte[] Content, string ContentType)> VoiceAsync(string parish, string conversation, string id, CancellationToken ct)
    {
        await AccessibleAsync(parish, conversation, ct);
        var row = await records.ReadAsync<InboxMessage>(RecordScopes.Parish(parish), "inboxMessage:" + id, ct);
        if (row?.Value is not { Voice: { } voice } message || message.Id != id || message.ConversationId != conversation) throw DomainException.NotFound("conversation");
        var stored = await store.OpenAsync(voice.StoragePath, ct) ?? throw DomainException.NotFound("conversation");
        byte[] content;
        try { content = VoiceKey(parish).Unprotect(stored); }
        catch (System.Security.Cryptography.CryptographicException) { content = []; } // tampered, or another key ring: fails the check below
        if (content.Length != voice.Size || !string.Equals(Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(content)), voice.Sha256, StringComparison.Ordinal))
            throw new DomainException("evidence_integrity_unavailable", "The stored voice message failed its integrity check.", FailureKind.Unavailable);
        return (content, voice.ContentType);
    }

    // Only the bytes decide: Matroska/WebM, Ogg, or an MP4 'ftyp' box.
    internal static string? DetectAudio(byte[] content) => content switch
    {
        [0x1A, 0x45, 0xDF, 0xA3, ..] => "audio/webm",
        [0x4F, 0x67, 0x67, 0x53, ..] => "audio/ogg",
        [_, _, _, _, 0x66, 0x74, 0x79, 0x70, ..] => "audio/mp4",
        _ => null
    };

    // Adds one message to a conversation the caller may write in (the receipt names resultId: the conversation for a start that joined a chat): the message, the conversation's new time, the caller's own read state
    // (and the chat back out of the archive for every participant who archived it, as a chat app does), the notices; then the live push.
    private async Task<InboxMessage> AppendAsync(string parish, Versioned<Conversation> row, Operation op, InboxMessage message, string action, CancellationToken ct,
        string? resultId = null)
    {
        var item = row.Value;
        await RequireReachableAsync(item, ct);
        // Staff replying in a member's office conversation write for the parish office, attributed to their own account.
        message.Id = op.Id;
        message.ConversationId = item.Id;
        message.AuthorAccountId = actor.AccountId;
        message.Capacity = item.Kind == "Office" && !item.ParticipantAccountIds.Contains(actor.AccountId) || item.Kind == "Direct" && item.CreatedBy == actor.AccountId ? "Office" : "Self";
        message.At = op.At;
        item.LastMessageAt = op.At;
        var changes = new List<RecordChange>
        {
            RecordChange.Create("inboxMessage:" + message.Id, "inboxMessage", message),
            RecordChange.Replace(Key(item.Id), "conversation", item, row.Version)
        };
        foreach (var account in item.ParticipantAccountIds.Append(actor.AccountId).Distinct(StringComparer.Ordinal))
        {
            var key = MemberKey(item.Id, account);
            var state = await records.ReadAsync<ConversationMember>(RecordScopes.Parish(parish), key, ct);
            var mine = account == actor.AccountId;
            if (!mine && state?.Value.Archived != true) continue;
            var value = state?.Value ?? new ConversationMember { ConversationId = item.Id, AccountId = account };
            value.Archived = false;
            if (mine) value.LastReadAt = value.SeenAt = op.At;
            changes.Add(state is null ? RecordChange.Create(key, "conversationMember", value) : RecordChange.Replace(key, "conversationMember", value, state.Version));
        }
        TrackNotices(parish, item, message, changes);
        await records.CommitAsync(RecordScopes.Parish(parish), op, action, item.Id, changes, new CommandResult { Id = resultId ?? message.Id, Status = "Sent" }, ct);
        await DispatchNoticesAsync(parish, item, message, ct);
        await PushAsync(parish, item, "inbox", ct);
        return message;
    }

    public async Task<ConversationDto> ArchiveAsync(string parish, string id, bool archived, CancellationToken ct)
    {
        var item = await AccessibleAsync(parish, id, ct);
        // Archiving changes only the caller's own view; the other participants keep the conversation.
        await SetMemberAsync(parish, id, m => m.Archived = archived, ct);
        return await ProjectAsync(parish, item, ct);
    }

    // Only a current super admin (signed in with the authenticator, as themself; never a recovery session) deletes a chat (owner, 15 December
    // 2026). It is hidden from everyone in it and from the office, and a new message starts a new chat; the chat and its messages stay stored.
    // The audit row names who deleted which chat and when (the operation carries only its id, never message text). Anyone else finds nothing.
    public async Task<CommandResult> DeleteAsync(string parish, string id, DeleteConversationDto request, CancellationToken ct)
    {
        if (!await platform.IsOperatorAsync(ct))
            throw DomainException.NotFound("conversation");
        await proof.RequireMfaAsync(ct);
        var op = actor.CreateOperation(request.OperationId, request, clock, "inbox-delete:v1:" + parish + ":" + id);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is { } prior)
            return prior;
        var row = await records.ReadAsync<Conversation>(RecordScopes.Parish(parish), Key(id), ct);
        if (row?.Value is not { } item || item.Id != id || item.ParishId != parish || item.DeletedAt is not null)
            throw DomainException.NotFound("conversation");
        item.DeletedAt = op.At;
        item.DeletedBy = actor.AccountId;
        var result = new CommandResult { Id = item.Id, Status = "Deleted" };
        await records.CommitAsync(RecordScopes.Parish(parish), op, "inbox.delete", item.Id, [RecordChange.Replace(Key(item.Id), "conversation", item, row.Version)], result, ct);
        await PushAsync(parish, item, "inbox", ct); // open lists and threads read again and find it gone
        return result;
    }

    internal async Task<Conversation> AccessibleAsync(string parish, string id, CancellationToken ct)
    {
        var item = (await records.ReadAsync<Conversation>(RecordScopes.Parish(parish), Key(id), ct) ?? throw DomainException.NotFound("conversation")).Value;
        if (item.ParishId != parish || item.DeletedAt is not null) // a deleted chat is gone for everyone
            throw DomainException.NotFound("conversation");
        if (parish == AdministrationInbox.Id) await RequireAdministrationAsync(ct);
        if (item.ParticipantAccountIds.Contains(actor.AccountId))
        {
            if (item.Kind == "Direct" && item.CreatedBy == actor.AccountId)
            {
                if (!await IsOfficeAsync(parish, ct)) throw DomainException.NotFound("conversation");
            }
            else await own.PersonalAsync(ct);
            return item;
        }
        if (item.Kind == "Office" && await IsOfficeAsync(parish, ct))
            return item;
        throw DomainException.NotFound("conversation");
    }

    private async Task SetMemberAsync(string parish, string conversation, Action<ConversationMember> change, CancellationToken ct)
    {
        var key = MemberKey(conversation, actor.AccountId);
        var row = await records.ReadAsync<ConversationMember>(RecordScopes.Parish(parish), key, ct);
        var value = row?.Value ?? new ConversationMember { ConversationId = conversation, AccountId = actor.AccountId };
        change(value);
        try
        {
            await records.CommitAsync(RecordScopes.Parish(parish), Operation.Create(Guid.NewGuid(), actor.AccountId, new { conversation }, clock), "inbox.state", conversation,
                [row is null ? RecordChange.Create(key, "conversationMember", value) : RecordChange.Replace(key, "conversationMember", value, row.Version)],
                new CommandResult { Id = conversation, Status = "Updated" }, ct);
        }
        catch (DomainException error) when (error.Code == "write_conflict") { }
    }

    private IEnumerable<RecordChange> NoticeChanges(string parish, Conversation item, InboxMessage message)
        => item.ParticipantAccountIds.Where(p => p != message.AuthorAccountId).Distinct(StringComparer.Ordinal)
            .Select(recipient => notifications.StageRequired(parish, recipient, "inbox.message",
                parish == AdministrationInbox.Id ? "You have a new message from a super admin." : "You have a new message from your parish.",
                "/api/parishes/" + parish + "/inbox/" + item.Id, "inbox:" + message.Id, "InboxParticipant", item.Id, message.At));

    private void TrackNotices(string parish, Conversation item, InboxMessage message, List<RecordChange> changes)
    {
        var notices = NoticeChanges(parish, item, message).ToArray();
        var ids = notices.Select(change => ((NotificationWork)change.Value!).Id).ToList();
        message.NotificationWorkIds = ids;
        item.NotificationWorkIds = [.. ids];
        changes.AddRange(notices);
    }

    public async Task<NotificationOutcomeDto> NotificationOutcomeAsync(string parish, string id, CancellationToken ct)
    {
        var item = await AccessibleAsync(parish, id, ct);
        return await outcomes.ReadAsync(parish, item.NotificationWorkIds, ct);
    }

    public async Task<NotificationOutcomeDto> MessageNotificationOutcomeAsync(string parish, string conversation, string id, CancellationToken ct)
    {
        await AccessibleAsync(parish, conversation, ct);
        var row = await records.ReadAsync<InboxMessage>(RecordScopes.Parish(parish), "inboxMessage:" + id, ct);
        if (row is null || row.Value.Id != id || row.Value.ConversationId != conversation) throw DomainException.NotFound("conversation");
        return await outcomes.ReadAsync(parish, row.Value.NotificationWorkIds, ct);
    }

    private async Task<InboxMessageDto> MessageViewAsync(string parish, InboxMessage item, CancellationToken ct)
    {
        var result = Project(item);
        result.NotificationOutcome = await outcomes.ReadAsync(parish, item.NotificationWorkIds, ct);
        return result;
    }

    private async Task DispatchNoticesAsync(string parish, Conversation item, InboxMessage message, CancellationToken ct)
    {
        foreach (var recipient in item.ParticipantAccountIds.Where(p => p != message.AuthorAccountId).Distinct(StringComparer.Ordinal))
            await notifications.DispatchAsync(parish, recipient, "inbox:" + message.Id, ct);
    }

    // The caller's latest chat of this kind with exactly these people in this parish.
    private async Task<Versioned<Conversation>?> SameChatAsync(string parish, string kind, string[] participants, CancellationToken ct)
    {
        var wanted = participants.ToHashSet(StringComparer.Ordinal);
        Versioned<Conversation>? best = null;
        foreach (var member in await records.CollectAsync<ConversationMember>(RecordScopes.Parish(parish), "conversationMember", ct, 2000, RecordConditions.Equal("accountId", actor.AccountId)))
            if (await records.ReadAsync<Conversation>(RecordScopes.Parish(parish), Key(member.Value.ConversationId), ct) is { } row
                && row.Value.ParishId == parish && row.Value.DeletedAt is null && row.Value.Kind == kind && wanted.SetEquals(row.Value.ParticipantAccountIds)
                && (best is null || row.Value.LastMessageAt > best.Value.LastMessageAt))
                best = row;
        return best;
    }

    private static string FirstLine(string body)
    {
        var line = body.Split('\n', 2)[0].Trim();
        return line.Length <= 80 ? line : line[..79].TrimEnd() + "…";
    }

    // Tells the other people of a conversation, in their open tabs, that it changed: the participants and the staff who have opened it.
    private async Task PushAsync(string parish, Conversation item, string type, CancellationToken ct)
    {
        var watchers = (await records.CollectAsync<ConversationMember>(RecordScopes.Parish(parish), "conversationMember", ct, 2000, RecordConditions.Equal("conversationId", item.Id)))
            .Select(m => m.Value.AccountId);
        foreach (var account in item.ParticipantAccountIds.Concat(watchers).Where(a => a != actor.AccountId).Distinct(StringComparer.Ordinal))
            live.Publish(account, new { type, parishId = parish, conversationId = item.Id });
    }

    private async Task<ConversationMember?> MemberAsync(string parish, string conversation, CancellationToken ct)
        => (await records.ReadAsync<ConversationMember>(RecordScopes.Parish(parish), MemberKey(conversation, actor.AccountId), ct))?.Value;

    private async Task<Versioned<Conversation>> ReadAsync(string parish, string id, CancellationToken ct)
        => await records.ReadAsync<Conversation>(RecordScopes.Parish(parish), Key(id), ct) ?? throw DomainException.NotFound("conversation");

    private async Task<ConversationDto> ProjectAsync(string parish, Conversation x, CancellationToken ct)
        => Project(x, await MemberAsync(parish, x.Id, ct));

    private static ConversationDto Project(Conversation x, ConversationMember? member)
    {
        return new ConversationDto
        {
            Id = x.Id, Kind = x.Kind, Subject = x.Subject, ParticipantAccountIds = [.. x.ParticipantAccountIds], CreatedBy = x.CreatedBy, LastMessageAt = x.LastMessageAt,
            Unread = member?.LastReadAt is not { } read || read < x.LastMessageAt, Archived = member?.Archived == true
        };
    }

    private static InboxMessageDto Project(InboxMessage m) => new()
    {
        Id = m.Id, AuthorAccountId = m.AuthorAccountId, Capacity = m.Capacity, Body = m.Body, At = m.At, VoiceSeconds = m.Voice?.Seconds, VoiceType = m.Voice?.ContentType,
        AttachmentKind = m.Attachment?.Kind, AttachmentName = m.Attachment?.FileName, AttachmentType = m.Attachment?.ContentType, AttachmentSize = m.Attachment?.Size
    };
}
