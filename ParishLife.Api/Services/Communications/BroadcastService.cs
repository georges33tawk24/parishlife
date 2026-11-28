// Purpose: runs parish broadcasts and templates (N05, proposed S26.09–S26.15/P26). Communications staff draft; a different staff member approves the
// exact version; sending resolves the audience at that moment (active linked parishioners or current ministry members with active verified
// accounts, minus optional-topic opt-outs) and stores one in-app copy for exactly those recipients. An approved broadcast may instead be scheduled
// for a UTC time; BroadcastScheduleProcessor stores it then, after checking the scheduler's access again. Sending also queues the outside
// delivery (email, WhatsApp, push) in the same commit when a channel is configured; a configured channel reports Queued (handed to the
// delivery worker, never "sent"), an unconfigured one NotConfigured.
// Main functions: SaveTemplateAsync, TemplateActionAsync, TemplatesAsync, SaveAsync, ActionAsync (approve, schedule, unschedule, send, cancel),
// ListAsync, PreviewAsync and MineAsync; helpers StaffAsync, CopyTemplate, ClearSchedule and Project.

using ParishLife.Api.DTOs.Communications;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Interfaces.Services.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Accounts;
using ParishLife.Api.Services.Ministries;

namespace ParishLife.Api.Services.Communications;

public class BroadcastService(IRecordTransactions records, IParishAccess access, BroadcastAudience audience, MinistryAccess own, ICurrentActor actor,
    MfaAccountAccess proof, TimeProvider clock, DeliveryQueue delivery, IPlatformAccess platform)
{
    internal const string Topic = "parish.broadcast";
    // A technical bound for one stored broadcast document, not an agreed audience limit.
    internal const int MaximumRecipients = 2000;
    // A technical bound on how far ahead a broadcast may be scheduled, not an agreed parish policy.
    internal static readonly TimeSpan ScheduleHorizon = TimeSpan.FromDays(366);
    private static RecordChange Fence(Versioned<Parish> root) => RecordChange.Replace("parish", "parish", root.Value, root.Version);
    private static DomainException Missing() => new("resource_not_found", "The requested item is unavailable.", FailureKind.NotFound);
    private static DomainException State(string message) => new("invalid_broadcast_state", message, FailureKind.Conflict);
    private static DomainException SameReviewer() => new("independent_approval_required", "A different staff member must approve this.", FailureKind.Forbidden);
    internal static string WorkKey(string id) => "broadcastWork:" + id;

    internal async Task<Versioned<Parish>> StaffAsync(string parish, CancellationToken ct)
    {
        await proof.RequireMfaAsync(ct);
        var root = await access.RequireAsync(parish, Permissions.CommunicationsManage, ct);
        await access.RequireModuleAsync(parish, "core", ct);
        return root;
    }

    public async Task<BroadcastTemplateDto> SaveTemplateAsync(string parish, string? id, SaveBroadcastTemplateDto request, CancellationToken ct)
    {
        var root = await StaffAsync(parish, ct);
        var op = actor.CreateOperation(request.OperationId, request, clock, "broadcast-template:v1:" + (id ?? "new"));
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is { } prior)
            return Project((await ReadAsync<BroadcastTemplate>(parish, "broadcastTemplate", prior.Id, t => t.ParishId, t => t.Id, ct)).Value);
        var old = id is null ? null : await ReadAsync<BroadcastTemplate>(parish, "broadcastTemplate", id, t => t.ParishId, t => t.Id, ct);
        if (old is not null && old.Value.Status != "Draft")
            throw State("Approved or retired templates are not edited; create a new template.");
        var item = old?.Value ?? new BroadcastTemplate { Id = op.Id, ParishId = parish };
        item.Name = Guard.Text(request.Name, "Name", 200);
        item.Title = Guard.Text(request.Title, "Title", 300);
        item.Body = Guard.Text(request.Body, "Body", 20000);
        item.Language = Language(request.Language);
        (item.TitleAr, item.BodyAr) = ArabicVersion.Pair(request.TitleAr, request.BodyAr, item.Language, 20000);
        item.UpdatedBy = actor.AccountId;
        item.UpdatedAt = op.At;
        await records.CommitAsync(RecordScopes.Parish(parish), op, "communications.template_save", item.Id,
            [Fence(root), old is null ? RecordChange.Create("broadcastTemplate:" + item.Id, "broadcastTemplate", item)
                : RecordChange.Replace("broadcastTemplate:" + item.Id, "broadcastTemplate", item, Versions.Require(request.Version))],
            new CommandResult { Id = item.Id, Status = item.Status }, ct);
        return Project(item);
    }

    public async Task<BroadcastTemplateDto> TemplateActionAsync(string parish, string id, BroadcastActionDto request, CancellationToken ct)
    {
        var root = await StaffAsync(parish, ct);
        var op = actor.CreateOperation(request.OperationId, request, clock, "broadcast-template-action:v1:" + id);
        var row = await ReadAsync<BroadcastTemplate>(parish, "broadcastTemplate", id, t => t.ParishId, t => t.Id, ct);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is not null)
            return Project(row.Value);
        var item = row.Value;
        switch (request.Action)
        {
            case "approve" when item.Status == "Draft":
                // a current super admin may approve their own draft (owner, 28 November 2026: "god mode")
                if (item.UpdatedBy == actor.AccountId && !await platform.IsOperatorAsync(ct)) throw SameReviewer();
                item.Status = "Approved";
                item.ApprovedBy = actor.AccountId;
                item.ApprovedAt = op.At;
                break;
            case "retire" when item.Status is "Draft" or "Approved":
                item.Status = "Retired";
                break;
            default:
                throw State("This template action is not available now.");
        }
        await records.CommitAsync(RecordScopes.Parish(parish), op, "communications.template_" + request.Action, id,
            [Fence(root), RecordChange.Replace("broadcastTemplate:" + id, "broadcastTemplate", item, Versions.Require(request.Version))],
            new CommandResult { Id = id, Status = item.Status }, ct);
        return Project(item);
    }

    public async Task<IReadOnlyList<Versioned<BroadcastTemplateDto>>> TemplatesAsync(string parish, CancellationToken ct)
    {
        await StaffAsync(parish, ct);
        return (await records.CollectAsync<BroadcastTemplate>(RecordScopes.Parish(parish), "broadcastTemplate", ct, 500))
            .OrderBy(r => r.Value.Name, StringComparer.Ordinal).Select(r => new Versioned<BroadcastTemplateDto> { Version = r.Version, Value = Project(r.Value) }).ToArray();
    }

    public async Task<BroadcastDto> SaveAsync(string parish, string? id, SaveBroadcastDto request, CancellationToken ct)
    {
        var root = await StaffAsync(parish, ct);
        var op = actor.CreateOperation(request.OperationId, request, clock, "broadcast:v1:" + (id ?? "new"));
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is { } prior)
            return Project((await ReadBroadcastAsync(parish, prior.Id, ct)).Value);
        var old = id is null ? null : await ReadBroadcastAsync(parish, id, ct);
        if (old is not null && old.Value.Status != "Draft")
            throw State("Only a draft broadcast can be edited; cancel it and draft a new one.");
        var item = old?.Value ?? new Broadcast { Id = op.Id, ParishId = parish };
        item.Audience = request.Audience is "Members" or "Ministry" ? request.Audience : throw new DomainException("invalid_input", "Use Members or Ministry.");
        item.MinistryId = item.Audience == "Ministry"
            ? (await own.ReadAsync(parish, Guard.Id(request.MinistryId ?? throw new DomainException("invalid_input", "Choose the ministry audience.")), ct)).Value.Id
            : null;
        if (request.TemplateId is { } templateId)
        {
            var template = (await ReadAsync<BroadcastTemplate>(parish, "broadcastTemplate", Guard.Id(templateId), t => t.ParishId, t => t.Id, ct)).Value;
            if (template.Status != "Approved") throw State("Only an approved template can be used.");
            CopyTemplate(item, template);
        }
        else
        {
            item.TemplateId = null;
            item.Title = Guard.Text(request.Title, "Title", 300);
            item.Body = Guard.Text(request.Body, "Body", 20000);
            item.Language = Language(request.Language);
            (item.TitleAr, item.BodyAr) = ArabicVersion.Pair(request.TitleAr, request.BodyAr, item.Language, 20000);
        }
        item.UpdatedBy = actor.AccountId;
        item.UpdatedAt = op.At;
        await records.CommitAsync(RecordScopes.Parish(parish), op, "communications.broadcast_save", item.Id,
            [Fence(root), old is null ? RecordChange.Create("broadcast:" + item.Id, "broadcast", item)
                : RecordChange.Replace("broadcast:" + item.Id, "broadcast", item, Versions.Require(request.Version))],
            new CommandResult { Id = item.Id, Status = item.Status }, ct);
        return Project(item);
    }

    internal static void CopyTemplate(Broadcast item, BroadcastTemplate template)
    {
        item.TemplateId = template.Id;
        item.Title = template.Title;
        item.Body = template.Body;
        item.Language = template.Language;
        item.TitleAr = template.TitleAr;
        item.BodyAr = template.BodyAr;
    }

    public async Task<BroadcastDto> ActionAsync(string parish, string id, BroadcastActionDto request, CancellationToken ct)
    {
        var root = await StaffAsync(parish, ct);
        var op = actor.CreateOperation(request.OperationId, request, clock, "broadcast-action:v1:" + id);
        var row = await ReadBroadcastAsync(parish, id, ct);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is not null)
            return Project(row.Value);
        var item = row.Value;
        var changes = new List<RecordChange> { Fence(root) };
        var wasScheduled = item.Status == "Scheduled";
        switch (request.Action)
        {
            // Approval pins the exact reviewed version: approved broadcasts cannot be edited, and a stale version is refused.
            case "approve" when item.Status == "Draft":
                // a current super admin may approve their own draft (owner, 28 November 2026: "god mode")
                if (item.UpdatedBy == actor.AccountId && !await platform.IsOperatorAsync(ct)) throw SameReviewer();
                item.Status = "Approved";
                item.ApprovedBy = actor.AccountId;
                item.ApprovedAt = op.At;
                break;
            // Scheduling stores nothing yet: the audience is resolved, and the scheduler's access checked again, at the scheduled time.
            case "schedule" when item.Status == "Approved":
                var when = Guard.Utc(request.ScheduledFor ?? throw new DomainException("invalid_input", "Choose the UTC time to store it."));
                if (when <= op.At || when > op.At + ScheduleHorizon)
                    throw new DomainException("invalid_input", "Choose a future time within a year.");
                item.Status = "Scheduled";
                item.ScheduledFor = when;
                item.ScheduledBy = actor.AccountId;
                item.ScheduledByAppointmentId = actor.ActingAppointmentId;
                item.ScheduleNote = null;
                changes.Add(RecordChange.Create(WorkKey(id), "broadcastWork", new BroadcastWork { Id = id, ParishId = parish, Kind = "Send", TargetId = id, DueAt = when }));
                break;
            case "unschedule" when item.Status == "Scheduled":
                item.Status = "Approved";
                ClearSchedule(item);
                break;
            case "send" when item.Status is "Approved" or "Scheduled":
                var (recipients, skipped) = await audience.ResolveAsync(parish, item, ct);
                item.RecipientAccountIds = recipients;
                item.SkippedByPreference = skipped;
                item.Status = "Sent";
                item.SentBy = actor.AccountId;
                item.SentAt = op.At;
                ClearSchedule(item);
                break;
            case "cancel" when item.Status is "Draft" or "Approved" or "Scheduled":
                item.CancelReason = Guard.Text(request.Reason, "Reason", 2000);
                item.Status = "Cancelled";
                ClearSchedule(item);
                break;
            default:
                throw State("This broadcast action is not available now.");
        }
        if (wasScheduled && await records.ReadAsync<BroadcastWork>(RecordScopes.Parish(parish), WorkKey(id), ct) is { } work)
            changes.Add(RecordChange.Remove(WorkKey(id), work.Version));
        changes.Add(RecordChange.Replace("broadcast:" + id, "broadcast", item, Versions.Require(request.Version)));
        if (request.Action == "send" && delivery.BroadcastWork(item) is { } queued)
            changes.Add(queued);
        await records.CommitAsync(RecordScopes.Parish(parish), op, "communications.broadcast_" + request.Action, id, changes,
            new CommandResult { Id = id, Status = item.Status }, ct, item.CancelReason);
        return Project(item);
    }

    internal static void ClearSchedule(Broadcast item)
    {
        item.ScheduledFor = null;
        item.ScheduledBy = null;
        item.ScheduledByAppointmentId = null;
    }

    public async Task<IReadOnlyList<Versioned<BroadcastDto>>> ListAsync(string parish, CancellationToken ct)
    {
        await StaffAsync(parish, ct);
        return (await records.CollectAsync<Broadcast>(RecordScopes.Parish(parish), "broadcast", ct, 500))
            .OrderByDescending(r => r.Value.UpdatedAt).Select(r => new Versioned<BroadcastDto> { Version = r.Version, Value = Project(r.Value) }).ToArray();
    }

    public async Task<BroadcastAudiencePreviewDto> PreviewAsync(string parish, string id, CancellationToken ct)
    {
        await StaffAsync(parish, ct);
        var (recipients, skipped) = await audience.ResolveAsync(parish, (await ReadBroadcastAsync(parish, id, ct)).Value, ct);
        return new BroadcastAudiencePreviewDto { EligibleCount = recipients.Count, SkippedByPreferenceCount = skipped };
    }

    // ponytail: scans at most 500 sent broadcasts in memory; index recipients if a parish ever sends more.
    public async Task<IReadOnlyList<ReceivedBroadcastDto>> MineAsync(string parish, CancellationToken ct)
    {
        await own.PersonalAsync(ct);
        await own.RootAsync(parish, ct);
        return (await records.CollectAsync<Broadcast>(RecordScopes.Parish(parish), "broadcast", ct, 500, RecordConditions.Equal("status", "Sent")))
            .Select(r => r.Value).Where(b => b.RecipientAccountIds.Contains(actor.AccountId, StringComparer.Ordinal))
            .OrderByDescending(b => b.SentAt)
            .Select(b => new ReceivedBroadcastDto { Id = b.Id, Title = b.Title, Body = b.Body, Language = b.Language, TitleAr = b.TitleAr, BodyAr = b.BodyAr, SentAt = b.SentAt })
            .ToArray();
    }

    internal static string Language(string? value) => value is "en" or "fr" or "ar" ? value : throw new DomainException("invalid_input", "Use en, fr or ar.");

    internal async Task<Versioned<T>> ReadAsync<T>(string parish, string type, string id, Func<T, string> parishOf, Func<T, string> idOf, CancellationToken ct)
        => await records.ReadAsync<T>(RecordScopes.Parish(parish), type + ":" + id, ct) is { } row && parishOf(row.Value) == parish && idOf(row.Value) == id ? row : throw Missing();

    private Task<Versioned<Broadcast>> ReadBroadcastAsync(string parish, string id, CancellationToken ct)
        => ReadAsync<Broadcast>(parish, "broadcast", id, b => b.ParishId, b => b.Id, ct);

    private static BroadcastTemplateDto Project(BroadcastTemplate x) => new()
    {
        Id = x.Id, Name = x.Name, Title = x.Title, Body = x.Body, Language = x.Language, TitleAr = x.TitleAr, BodyAr = x.BodyAr, Status = x.Status,
        UpdatedBy = x.UpdatedBy, UpdatedAt = x.UpdatedAt, ApprovedBy = x.ApprovedBy, ApprovedAt = x.ApprovedAt
    };

    internal BroadcastDto Project(Broadcast x) => new()
    {
        Id = x.Id, Audience = x.Audience, MinistryId = x.MinistryId, Title = x.Title, Body = x.Body, Language = x.Language, TitleAr = x.TitleAr, BodyAr = x.BodyAr,
        TemplateId = x.TemplateId, AutomationId = x.AutomationId, Status = x.Status, UpdatedBy = x.UpdatedBy, ApprovedBy = x.ApprovedBy, ApprovedAt = x.ApprovedAt,
        ScheduledFor = x.ScheduledFor, ScheduledBy = x.ScheduledBy, ScheduleNote = x.ScheduleNote, SentBy = x.SentBy, SentAt = x.SentAt,
        CancelReason = x.CancelReason, RecipientCount = x.RecipientAccountIds.Count, SkippedByPreferenceCount = x.SkippedByPreference,
        // "Stored" is the S26.10 in-app meaning: saved for the intended recipient, not read. An outside channel is at most "Queued": handed to the
        // delivery worker, which follows each person's choices; nothing here claims it was sent or received.
        Channels = [new BroadcastChannelDto { Channel = "InApp", Status = x.Status == "Sent" ? "Stored" : "NotSent" },
            .. DeliveryQueue.ChannelNames.Select(c => new BroadcastChannelDto
            { Channel = c, Status = !delivery.Configured(c) ? "NotConfigured" : x.Status == "Sent" ? "Queued" : "NotSent" })]
    };
}
