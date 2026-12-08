// Purpose: manages staff appointments and head designations authorized by the bishop or, equally, a ParishLife super admin (owner decision,
// 23 November 2026; both confirm with password and authenticator, and the issuer's authority must still be current at acceptance), with accepted dates, explicit duties, history and conditional scope fences.
// Owner, 2 December 2026: the acceptance deadline defaults to 14 days, evidence is Verbal/Document/Both with an attached private file
// (AppointmentEvidenceService), restrictions are one optional note, and lists name each appointee.
// Owner, 8 December 2026: a person not on ParishLife yet is invited by name and email; the record waits with an empty AccountId and the
// hash of a private link, which the account that confirmed that email claims after signing up (ClaimAsync), then answers as usual.
// Main functions: InviteAsync, ClaimAsync, DecideAsync, ActAsync, DesignateHeadAsync, EndHeadAsync, GetAsync, ListAsync, OwnAsync, ScopeAsync, WorkspaceAsync; helpers enforce current authority and interval conflicts.

using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;
using ParishLife.Api.Configuration;
using ParishLife.Api.Authorization;
using ParishLife.Api.Identity;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Repositories.Organizations;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Interfaces.Services.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Accounts;

namespace ParishLife.Api.Services.Organizations;

public class StaffAppointmentService(IRecordTransactions records, IParishRepository parishes, ICurrentActor actor,
    IAccountDirectory accounts, IArchdioceseAuthority bishops, StaffAppointmentAccess access, IStaffAppointmentDirectory directory,
    MfaAccountAccess proof, TimeProvider clock, IPlatformAccess platform, UserManager<ParishUser> users, AppointmentEvidenceService evidenceFiles,
    IStaffInviteDelivery invites, IOptions<DeliveryOptions> site)
{
    private class AppointmentScope
    {
        public required RecordScope Scope { get; init; }
        public required object Root { get; init; }
        public required string Version { get; init; }
        public required string RootKey { get; init; }
        public required string Name { get; init; }
        public Parish? Parish { get; init; }
        public RecordChange Fence(string? expected = null) => RecordChange.Replace(RootKey, RootKey, Root, expected ?? Version);
    }

    public async Task<Versioned<AppointmentScopeDto>> ScopeAsync(string archdioceseId, string? parishId, CancellationToken ct)
    {
        await bishops.RequireBishopAsync(archdioceseId, ct);
        var context = await ContextAsync(archdioceseId, parishId, ct, explain: true);
        return new Versioned<AppointmentScopeDto>
        {
            Value = new AppointmentScopeDto
            {
                ArchdioceseId = archdioceseId,
                ParishId = parishId,
                Name = context.Name,
                ParishStatus = context.Parish?.Status
            },
            Version = context.Version
        };
    }

    public async Task<StaffAppointmentDto> InviteAsync(string archdioceseId, string? parishId, InviteStaffAppointmentDto request, CancellationToken ct)
    {
        var bishop = await FreshAuthorityAsync(archdioceseId, request.CurrentPassword, request.CurrentCode, ct);
        var context = await ContextAsync(archdioceseId, parishId, ct, explain: true);
        var expectedRole = parishId is null ? StaffAppointmentRole.ArchdioceseAdmin : StaffAppointmentRole.Priest;
        if (request.Role != expectedRole || request.IsHead && expectedRole != StaffAppointmentRole.Priest)
            throw new DomainException("invalid_staff_role", "Choose the role appropriate to this exact organization scope.");
        if (context.Parish?.Status == ParishStatus.Closed)
            throw State("This parish is closed for new appointments.");
        StaffAppointmentRules.ValidateDuties(expectedRole, request.Allows, request.Denies);
        // The form no longer asks for an acceptance deadline (owner, 2 December 2026); it is computed here, and fixed by the
        // operation's first attempt (the fingerprint holds the request as sent, so a retry reads the saved appointment).
        var acceptBy = request.AcceptBy ?? StaffAppointmentRules.DefaultAcceptBy(clock.GetUtcNow(), request.EndsAt);
        StaffAppointmentRules.ValidateDates(request.StartsAt, request.EndsAt, acceptBy, request.ReviewDueAt, clock.GetUtcNow());
        var (account, inviteeName, inviteeEmail) = await NomineeAsync(request, ct);
        var operation = Operation.Create(request.OperationId, actor.AccountId, new
        {
            Kind = "staff.invite",
            ArchdioceseId = archdioceseId,
            ParishId = parishId,
            request.ScopeVersion,
            request.AccountId,
            request.InviteeName,
            request.InviteeEmail,
            request.Role,
            request.Allows,
            request.Denies,
            request.StartsAt,
            request.EndsAt,
            request.AcceptBy,
            request.ReviewDueAt,
            request.IsHead,
            request.Reason,
            request.EvidenceReference,
            request.EvidenceKind,
            request.EvidenceFileId,
            request.Restrictions
        }, clock, actingAppointmentId: bishop.Acting);
        if (await records.ReplayAsync<StaffAppointment>(context.Scope, operation, ct) is { } prior)
            return View((await ReadAsync(context.Scope, archdioceseId, parishId, prior.Id, ct)).Value, context.Name, true);
        // The private link of an email invitation: only its hash is stored, and the token is shown once, in this answer.
        var token = account.Length == 0 ? Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_') : null;
        var evidenceText = await evidenceFiles.DescribeAsync(archdioceseId, request.EvidenceKind, request.EvidenceFileId, request.EvidenceReference, ct);
        var value = new StaffAppointment
        {
            Id = operation.Id,
            ArchdioceseId = archdioceseId,
            ParishId = parishId,
            AccountId = account,
            Role = expectedRole,
            ScopeName = context.Name,
            Allows = request.Allows.Order(StringComparer.Ordinal).ToArray(),
            Denies = request.Denies.Order(StringComparer.Ordinal).ToArray(),
            StartsAt = request.StartsAt,
            EndsAt = request.EndsAt,
            AcceptBy = acceptBy,
            ReviewDueAt = request.ReviewDueAt,
            InvitedBy = actor.AccountId,
            InvitedAt = clock.GetUtcNow(),
            AuthorizingBishopAppointmentId = bishop.Authority,
            Reason = Guard.Text(request.Reason, "Appointment reason", 2000),
            EvidenceReference = evidenceText,
            EvidenceKind = request.EvidenceKind,
            EvidenceFileId = request.EvidenceFileId is { } file ? Guard.Id(file) : null,
            Restrictions = string.IsNullOrWhiteSpace(request.Restrictions) ? null : Guard.Text(request.Restrictions, "Restrictions", 1000),
            HeadStartsAt = request.IsHead ? request.StartsAt : null,
            HeadEndsAt = request.IsHead ? request.EndsAt : null,
            InviteeName = inviteeName,
            InviteeEmail = inviteeEmail,
            ClaimTokenHash = token is null ? null : Hash(token)
        };
        var view = View(await records.CommitAsync(context.Scope, operation, "staff_appointment.invited", value.Id,
            [context.Fence(Versions.Require(request.ScopeVersion)), RecordChange.Create(StaffAppointmentAccess.Key(value.Id), "staffAppointment", value)],
            value, ct, value.Reason), context.Name, true);
        if (token is not null)
        {
            view.ClaimToken = token;
            view.InviteEmailSent = await SendInviteAsync(value, context.Name, token, ct);
        }
        return view;
    }

    // An existing account (AccountId), or a person invited by name and email. An email that an active verified account has confirmed
    // is invited as that account directly, so the invitation waits in its My account.
    private async Task<(string Account, string? Name, string? Email)> NomineeAsync(InviteStaffAppointmentDto request, CancellationToken ct)
    {
        if (request.AccountId is { } chosen && chosen != Guid.Empty)
        {
            if (!string.IsNullOrWhiteSpace(request.InviteeEmail))
                throw new DomainException("nominee_choice", "Choose a person found by name, or invite by email, not both.");
            var id = Guard.Id(chosen);
            if (id == actor.AccountId || !await accounts.IsActiveVerifiedAsync(id, ct))
                throw new DomainException("nominee_unavailable", "Invite another existing active verified account.");
            return (id, null, null);
        }
        var email = request.InviteeEmail?.Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(email) || email.Length > 254 || email.IndexOf('@') is < 1 || email.EndsWith('@'))
            throw new DomainException("nominee_required", "Find the person by name, or give their name and email to invite them.");
        var name = Guard.Text(request.InviteeName, "Name", 120);
        ParishUser? existing = null;
        try { existing = await users.FindByEmailAsync(email); }
        catch (InvalidOperationException) { /* several accounts share it: invite by link, which the confirmed owner claims */ }
        if (existing is { EmailConfirmed: true } && await accounts.IsActiveVerifiedAsync(existing.Id, ct))
        {
            if (existing.Id == actor.AccountId)
                throw new DomainException("nominee_unavailable", "Invite another existing active verified account.");
            return (existing.Id, null, null);
        }
        return (string.Empty, name, email);
    }

    private async Task<bool> SendInviteAsync(StaffAppointment value, string place, string token, CancellationToken ct)
    {
        var query = "a=" + Uri.EscapeDataString(value.ArchdioceseId) + (value.ParishId is null ? "" : "&p=" + Uri.EscapeDataString(value.ParishId))
            + "&i=" + Uri.EscapeDataString(value.Id) + "&t=" + Uri.EscapeDataString(token);
        var link = site.Value.SiteUrl.TrimEnd('/') + "/index.html#staff-invite=" + Uri.EscapeDataString(query);
        var role = value.Role == StaffAppointmentRole.Priest ? "priest of " + place : "staff of " + place;
        try { return await invites.SendAsync(value.InviteeEmail!, value.InviteeName!, role, link, value.AcceptBy, ct); }
        catch (Exception error) when (error is HttpRequestException or TaskCanceledException) { return false; } // the link on screen still works
    }

    // The account that confirmed the invited email claims the invitation with its private link; it then answers it like any other.
    public async Task<StaffAppointmentDto> ClaimAsync(ClaimStaffAppointmentDto request, CancellationToken ct)
    {
        if (actor.ActingAppointmentId is not null)
            throw new DomainException("personal_capacity_required", "Clear the appointment selection when claiming your own invitation.", FailureKind.Forbidden);
        if (!await accounts.IsActiveVerifiedAsync(actor.AccountId, ct))
            throw Missing();
        var archdioceseId = Guard.Id(request.ArchdioceseId);
        string? parishId = request.ParishId is { } parish && parish != Guid.Empty ? Guard.Id(parish) : null;
        var id = Guard.Id(request.AppointmentId);
        var context = await ContextAsync(archdioceseId, parishId, ct);
        var row = await ReadAsync(context.Scope, archdioceseId, parishId, id, ct);
        if (row.Value.AccountId == actor.AccountId)
            return View(row.Value, context.Name); // already claimed by this account
        var value = row.Value;
        if (value.AccountId.Length != 0 || value.ClaimTokenHash is null || string.IsNullOrEmpty(request.Token)
            || !CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(value.ClaimTokenHash), Encoding.ASCII.GetBytes(Hash(request.Token))))
            throw Missing();
        if (value.Status != "Invited" || value.AcceptBy <= clock.GetUtcNow())
            throw State("This invitation is no longer open. Ask the bishop or a ParishLife administrator for a new one.");
        var user = await users.FindByIdAsync(actor.AccountId) ?? throw Missing();
        if (!user.EmailConfirmed || !string.Equals(user.Email?.Trim(), value.InviteeEmail, StringComparison.OrdinalIgnoreCase))
            throw new DomainException("invite_email_mismatch", "This invitation was sent to another email address. Sign in with the account that uses that address, or sign up with it.", FailureKind.Forbidden);
        if (value.InvitedBy == actor.AccountId)
            throw Missing();
        // The token is a credential: the fingerprint names only the appointment.
        var operation = actor.CreateOperation(request.OperationId, new { Kind = "staff.claim", ArchdioceseId = archdioceseId, ParishId = parishId, AppointmentId = id },
            clock, "staff-claim:" + id);
        if (await records.ReplayAsync<StaffAppointment>(context.Scope, operation, ct) is { } prior)
            return View((await ReadAsync(context.Scope, archdioceseId, parishId, prior.Id, ct)).Value, context.Name);
        value.AccountId = actor.AccountId;
        value.ClaimTokenHash = null;
        value.ClaimedAt = clock.GetUtcNow();
        return View(await records.CommitAsync(context.Scope, operation, "staff_appointment.claimed", id,
            [RecordChange.Replace(StaffAppointmentAccess.Key(id), "staffAppointment", value, row.Version)], value, ct), context.Name);
    }

    private static string Hash(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    public async Task<StaffAppointmentDto> DecideAsync(string archdioceseId, string? parishId, string id, DecideStaffAppointmentDto request, CancellationToken ct)
    {
        if (request.Accept is null)
            throw new DomainException("decision_required", "Explicitly accept or decline this invitation.");
        await proof.RequireMfaAsync(ct);
        if (actor.ActingAppointmentId is not null)
            throw new DomainException("personal_capacity_required", "Clear the appointment selection when responding to your own invitation.", FailureKind.Forbidden);
        var context = await ContextAsync(archdioceseId, parishId, ct);
        var row = await ReadAsync(context.Scope, archdioceseId, parishId, id, ct);
        if (row.Value.AccountId != actor.AccountId)
            throw Missing();
        var operation = actor.CreateOperation(request.OperationId, request, clock, "staff-response:" + id);
        if (await records.ReplayAsync<StaffAppointment>(context.Scope, operation, ct) is { } prior)
            return View((await ReadAsync(context.Scope, archdioceseId, parishId, prior.Id, ct)).Value, context.Name);
        var value = row.Value;
        if (value.Status != "Invited" || value.AcceptBy <= clock.GetUtcNow() || value.EndsAt <= clock.GetUtcNow())
            throw State("Only a current pending invitation can be accepted or declined.");
        if (request.Accept.Value)
        {
            if (context.Parish?.Status == ParishStatus.Closed)
                throw State("This parish is closed for new appointments.");
            await IssuingBishopCurrentAsync(value, ct);
            value.Status = "Accepted";
            value.RespondedAt = clock.GetUtcNow();
            await NoConflictAsync(context, value, ct);
        }
        else
        {
            value.Status = "Declined";
            value.RespondedAt = clock.GetUtcNow();
        }
        value.ResponseReason = string.IsNullOrWhiteSpace(request.Reason) ? null : Guard.Text(request.Reason, "Response reason", 2000);
        return View(await records.CommitAsync(context.Scope, operation, "staff_appointment.responded", id,
            [context.Fence(), RecordChange.Replace(StaffAppointmentAccess.Key(id), "staffAppointment", value, Versions.Require(request.Version))],
            value, ct, value.ResponseReason), context.Name);
    }

    public async Task<StaffAppointmentDto> ActAsync(string archdioceseId, string? parishId, string id, ActStaffAppointmentDto request, CancellationToken ct)
    {
        var bishop = await FreshAuthorityAsync(archdioceseId, request.CurrentPassword, request.CurrentCode, ct);
        if (request.Action is null || !Enum.IsDefined(request.Action.Value))
            throw new DomainException("invalid_staff_action", "Choose a supported appointment action.");
        if (request.Action != StaffAppointmentAction.Review && request.ReviewDueAt is not null)
            throw new DomainException("invalid_review_date", "Change the review date only through the explicit review action.");
        var context = await ContextAsync(archdioceseId, parishId, ct);
        var operation = Operation.Create(request.OperationId, actor.AccountId,
            new { Kind = "staff.action", ArchdioceseId = archdioceseId, ParishId = parishId, Id = id, request.Action, request.Version, request.Reason, request.ReviewDueAt },
            clock, actingAppointmentId: bishop.Acting);
        if (await records.ReplayAsync<StaffAppointment>(context.Scope, operation, ct) is { } prior)
            return View((await ReadAsync(context.Scope, archdioceseId, parishId, prior.Id, ct)).Value, context.Name, true);
        var row = await ReadAsync(context.Scope, archdioceseId, parishId, id, ct);
        var value = row.Value;
        var reason = Guard.Text(request.Reason, "Action reason", 2000);
        var changes = new List<RecordChange> { context.Fence() };
        switch (request.Action.Value)
        {
            case StaffAppointmentAction.Suspend:
                if (value.Status != "Accepted" || value.EndsAt <= clock.GetUtcNow())
                    throw State("Suspend only a current accepted appointment.");
                value.Status = "Suspended";
                break;
            case StaffAppointmentAction.Resume:
                if (value.Status != "Suspended" || value.EndsAt <= clock.GetUtcNow() || context.Parish?.Status == ParishStatus.Closed)
                    throw State("Resume only an unexpired suspended appointment in an open scope.");
                value.Status = "Accepted";
                await NoConflictAsync(context, value, ct);
                break;
            case StaffAppointmentAction.Revoke:
                if (value.Status is not ("Invited" or "Accepted" or "Suspended"))
                    throw State("This appointment can no longer be revoked.");
                value.Status = "Revoked";
                break;
            case StaffAppointmentAction.Review:
                if (value.Status is not ("Accepted" or "Suspended"))
                    throw State("Review an accepted or suspended appointment.");
                if (request.ReviewDueAt is { } due && (Guard.Utc(due) <= clock.GetUtcNow() || value.EndsAt is { } end && due >= end))
                    throw new DomainException("invalid_review_date", "The next review must be future and within the appointment period.");
                var review = new StaffAppointmentReview
                {
                    Id = operation.Id,
                    AppointmentId = id,
                    ReviewedBy = actor.AccountId,
                    ReviewedAt = clock.GetUtcNow(),
                    Reason = reason,
                    PreviousDueAt = value.ReviewDueAt,
                    NewDueAt = request.ReviewDueAt ?? value.ReviewDueAt
                };
                value.LastReviewedAt = review.ReviewedAt;
                value.LastReviewedBy = actor.AccountId;
                value.ReviewDueAt = review.NewDueAt;
                changes.Add(RecordChange.Create("staffReview:" + operation.Id, "staffAppointmentReview", review));
                break;
        }
        value.LastActionAt = clock.GetUtcNow();
        value.LastActionBy = actor.AccountId;
        value.LastActionReason = reason;
        changes.Add(RecordChange.Replace(StaffAppointmentAccess.Key(id), "staffAppointment", value, Versions.Require(request.Version)));
        return View(await records.CommitAsync(context.Scope, operation, "staff_appointment." + request.Action.Value.ToString().ToLowerInvariant(), id,
            changes, value, ct, reason), context.Name, true);
    }

    public async Task<StaffAppointmentDto> DesignateHeadAsync(string archdioceseId, string parishId, string id, DesignateHeadPriestDto request, CancellationToken ct)
    {
        var bishop = await FreshAuthorityAsync(archdioceseId, request.CurrentPassword, request.CurrentCode, ct);
        var context = await ContextAsync(archdioceseId, parishId, ct);
        var operation = Operation.Create(request.OperationId, actor.AccountId,
            new { Kind = "staff.head.designate", ArchdioceseId = archdioceseId, ParishId = parishId, Id = id, request.Version, request.StartsAt, request.EndsAt, request.Reason, request.EvidenceReference,
                request.EvidenceKind, request.EvidenceFileId },
            clock, actingAppointmentId: bishop.Acting);
        if (await records.ReplayAsync<StaffAppointment>(context.Scope, operation, ct) is { } prior)
            return View((await ReadAsync(context.Scope, archdioceseId, parishId, prior.Id, ct)).Value, context.Name, true);
        var row = await ReadAsync(context.Scope, archdioceseId, parishId, id, ct);
        var value = row.Value;
        if (value.Role != StaffAppointmentRole.Priest || value.Status != "Accepted" || value.EndsAt <= clock.GetUtcNow()
            || context.Parish?.Status == ParishStatus.Closed || value.HasHeadPeriod && (value.HeadEndsAt is null || value.HeadEndsAt > clock.GetUtcNow()))
            throw State("Use an accepted priest appointment with no current or future head designation; explicitly end an existing designation first.");
        var start = Guard.Utc(request.StartsAt);
        if (start < clock.GetUtcNow() || start < value.EffectiveStart
            || request.EndsAt is { } end && Guard.Utc(end) <= start
            || value.EndsAt is { } last && (request.EndsAt is null || request.EndsAt > last))
            throw new DomainException("invalid_head_period", "Use a nonhistorical head period within the accepted priest appointment.");
        var change = HeadChange(operation.Id, value, request.Reason,
            await evidenceFiles.DescribeAsync(archdioceseId, request.EvidenceKind, request.EvidenceFileId, request.EvidenceReference, ct));
        value.HeadStartsAt = start;
        value.HeadEndsAt = request.EndsAt;
        change.NewStartsAt = start;
        change.NewEndsAt = request.EndsAt;
        await NoConflictAsync(context, value, ct);
        return View(await CommitHeadAsync(context, row, operation, change, request.Version, ct), context.Name, true);
    }

    public async Task<StaffAppointmentDto> EndHeadAsync(string archdioceseId, string parishId, string id, EndHeadPriestDto request, CancellationToken ct)
    {
        var bishop = await FreshAuthorityAsync(archdioceseId, request.CurrentPassword, request.CurrentCode, ct);
        var context = await ContextAsync(archdioceseId, parishId, ct);
        var operation = Operation.Create(request.OperationId, actor.AccountId,
            new { Kind = "staff.head.end", ArchdioceseId = archdioceseId, ParishId = parishId, Id = id, request.Version, request.EndsAt, request.Reason, request.EvidenceReference,
                request.EvidenceKind, request.EvidenceFileId },
            clock, actingAppointmentId: bishop.Acting);
        if (await records.ReplayAsync<StaffAppointment>(context.Scope, operation, ct) is { } prior)
            return View((await ReadAsync(context.Scope, archdioceseId, parishId, prior.Id, ct)).Value, context.Name, true);
        var row = await ReadAsync(context.Scope, archdioceseId, parishId, id, ct);
        var value = row.Value;
        var end = Guard.Utc(request.EndsAt);
        if (!value.HasHeadPeriod || !value.ReservesPeriod || end < clock.GetUtcNow() || end < value.HeadStartsAt
            || value.HeadEndsAt is { } last && end > last || value.EndsAt is { } roleEnd && end > roleEnd)
            throw new DomainException("invalid_head_period", "Explicitly end or cancel the reserved head period without extending it or backdating changes.");
        var change = HeadChange(operation.Id, value, request.Reason,
            await evidenceFiles.DescribeAsync(archdioceseId, request.EvidenceKind, request.EvidenceFileId, request.EvidenceReference, ct));
        value.HeadEndsAt = end;
        change.NewStartsAt = value.HeadStartsAt;
        change.NewEndsAt = end;
        return View(await CommitHeadAsync(context, row, operation, change, request.Version, ct), context.Name, true);
    }

    public async Task<Versioned<StaffAppointmentDto>> GetAsync(string archdioceseId, string? parishId, string id, CancellationToken ct)
    {
        var context = await ContextAsync(archdioceseId, parishId, ct);
        var row = await ReadAsync(context.Scope, archdioceseId, parishId, id, ct);
        var bishopView = false;
        if (row.Value.AccountId == actor.AccountId)
        {
            if (!await accounts.IsActiveVerifiedAsync(actor.AccountId, ct))
                throw Missing();
        }
        else
            bishopView = await access.RequireReaderAsync(archdioceseId, parishId, ct);
        var view = View(row.Value, context.Name, bishopView);
        view.AccountName = (await NamesAsync([row.Value.AccountId], ct)).GetValueOrDefault(row.Value.AccountId) ?? view.AccountName;
        return new Versioned<StaffAppointmentDto> { Value = view, Version = row.Version };
    }

    public async Task<Page<Versioned<StaffAppointmentDto>>> ListAsync(string archdioceseId, string? parishId, int size, string? cursor, CancellationToken ct)
    {
        var bishopView = await access.RequireReaderAsync(archdioceseId, parishId, ct);
        var context = await ContextAsync(archdioceseId, parishId, ct, explain: true);
        var page = await records.PageAsync<StaffAppointment>(context.Scope, "staffAppointment", size, cursor, ct);
        // Those who read the list see each appointee's name, not an account reference (owner, 2 December 2026).
        var names = await NamesAsync(page.Items.Select(row => row.Value.AccountId), ct);
        return new Page<Versioned<StaffAppointmentDto>>
        {
            Items = page.Items.Select(row =>
            {
                var view = View(row.Value, context.Name, bishopView);
                view.AccountName = names.GetValueOrDefault(row.Value.AccountId) ?? view.AccountName;
                return new Versioned<StaffAppointmentDto> { Value = view, Version = row.Version };
            }).ToArray(),
            ContinuationToken = page.ContinuationToken
        };
    }

    // Display name, else username, of each account on one bounded page; an account that no longer exists has no name.
    private async Task<Dictionary<string, string>> NamesAsync(IEnumerable<string> ids, CancellationToken ct)
    {
        var names = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var id in ids.Where(x => x.Length != 0).Distinct(StringComparer.Ordinal).Take(100))
        {
            ct.ThrowIfCancellationRequested();
            if (await users.FindByIdAsync(id) is { } user)
                names[id] = string.IsNullOrWhiteSpace(user.DisplayName) ? user.UserName ?? string.Empty : user.DisplayName;
        }
        return names;
    }

    public async Task<AppointmentWorkspaceDto> WorkspaceAsync(string archdioceseId, string? parishId, string id, CancellationToken ct)
    {
        var row = await access.RequireOwnAsync(archdioceseId, parishId, id, ct);
        var context = await ContextAsync(archdioceseId, parishId, ct);
        var denies = parishId is null ? [] : (await parishes.GetGrantAsync(parishId, actor.AccountId, ct))?.Denies ?? [];
        var appointments = parishId is null ? [] : await AppointmentsAsync(context, ct);
        var now = clock.GetUtcNow();
        return new AppointmentWorkspaceDto
        {
            Appointment = View(row.Value, context.Name),
            OrganizationName = context.Name,
            Capabilities = row.Value.Allows.Except(row.Value.Denies.Concat(denies), StringComparer.Ordinal).ToArray(),
            HasCurrentHead = parishId is null ? null : appointments.Any(value => value.Value.IsHead(now)),
            HasHeadReservation = parishId is null ? null : appointments.Any(value => value.Value.ReservesPeriod && value.Value.HasHeadPeriod
                && (value.Value.HeadEndsAt is null || now < value.Value.HeadEndsAt))
        };
    }

    public async Task<Page<Versioned<StaffAppointmentDto>>> OwnAsync(int size, string? cursor, CancellationToken ct)
    {
        if (!await accounts.IsActiveVerifiedAsync(actor.AccountId, ct))
            throw Missing();
        var page = await directory.ForAccountAsync(actor.AccountId, size, cursor, ct);
        return new Page<Versioned<StaffAppointmentDto>>
        {
            Items = page.Items.Select(row => new Versioned<StaffAppointmentDto>
            {
                Value = View(row.Value, row.Value.ScopeName),
                Version = row.Version
            }).ToArray(),
            ContinuationToken = page.ContinuationToken
        };
    }

    // The archdiocese's current bishop, or a ParishLife super admin in the bishop's place; either confirms with password and authenticator.
    // Authority is the bishop appointment id, or OperatorAuthority + the super admin's account for an appointment a super admin issued.
    private const string OperatorAuthority = "platform-operator:";

    private sealed record Issuer(string Authority, string? Acting);

    private async Task<Issuer> FreshAuthorityAsync(string id, string password, string code, CancellationToken ct)
    {
        Issuer issuer;
        try
        {
            var bishop = await bishops.RequireBishopAppointmentAsync(id, ct);
            issuer = new Issuer(bishop.Value.Id, bishop.Value.Id);
        }
        catch (DomainException e) when (e.Kind is FailureKind.Forbidden or FailureKind.NotFound)
        {
            await platform.RequireOperatorAsync(ct);
            issuer = new Issuer(OperatorAuthority + actor.AccountId, null);
        }
        var user = await proof.RequireMfaAsync(ct);
        await proof.PasswordOrFreshSignInAsync(user, password, ct);
        await proof.AuthenticatorAsync(user, code);
        return issuer;
    }

    // explain: only after the caller's authority over the archdiocese is checked, a church that is not under this archdiocese is
    // named as such (the owner saw only "The appointment is unavailable" when appointing a priest to a church of another archdiocese).
    private async Task<AppointmentScope> ContextAsync(string archdioceseId, string? parishId, CancellationToken ct, bool explain = false)
    {
        var organization = await parishes.GetArchdioceseAsync(archdioceseId, ct) ?? throw Missing();
        if (!organization.Value.Verified)
            throw Missing();
        if (parishId is null)
            return new AppointmentScope
            {
                Scope = StaffAppointmentAccess.Scope(archdioceseId, null),
                Root = organization.Value,
                Version = organization.Version,
                RootKey = "organization",
                Name = organization.Value.Name
            };
        var parish = await parishes.GetAsync(parishId, ct) ?? throw Missing();
        if (parish.Value.JurisdictionArchdioceseId != archdioceseId)
            throw explain
                ? new DomainException("parish_not_in_archdiocese", "This church is not under this archdiocese. Place it under the archdiocese first (Organizations), then appoint its priest.", FailureKind.Conflict)
                : Missing();
        return new AppointmentScope
        {
            Scope = StaffAppointmentAccess.Scope(archdioceseId, parishId),
            Root = parish.Value,
            Version = parish.Version,
            RootKey = "parish",
            Name = parish.Value.Name,
            Parish = parish.Value
        };
    }

    private async Task<Versioned<StaffAppointment>> ReadAsync(RecordScope scope, string archdioceseId, string? parishId, string id, CancellationToken ct)
    {
        var row = await records.ReadAsync<StaffAppointment>(scope, StaffAppointmentAccess.Key(id), ct) ?? throw Missing();
        if (row.Value.Id != id || row.Value.ArchdioceseId != archdioceseId || row.Value.ParishId != parishId)
            throw Missing();
        return row;
    }

    private async Task IssuingBishopCurrentAsync(StaffAppointment value, CancellationToken ct)
    {
        if (value.AuthorizingBishopAppointmentId.StartsWith(OperatorAuthority, StringComparison.Ordinal))
        {
            // Issued by a super admin: that account must still be an active super admin with an authenticator.
            var issuer = await users.FindByIdAsync(value.InvitedBy);
            if (value.AuthorizingBishopAppointmentId != OperatorAuthority + value.InvitedBy
                || issuer is not { Active: true, PlatformOperator: true, TwoFactorEnabled: true } || !AccountVerification.IsVerified(issuer))
                throw State("The issuing administrator's authority must be current when the invitation is accepted.");
            return;
        }
        var scope = StaffAppointmentAccess.Scope(value.ArchdioceseId, null);
        var seat = await records.ReadAsync<BishopSeat>(scope, "bishopSeat", ct);
        var bishop = seat is null ? null : await records.ReadAsync<BishopAppointment>(scope, "bishopAppointment:" + seat.Value.AppointmentId, ct);
        if (bishop is null || bishop.Value.Id != value.AuthorizingBishopAppointmentId || bishop.Value.AccountId != value.InvitedBy
            || !bishop.Value.IsEffective(clock.GetUtcNow()) || !await proof.IsVerifiedMfaAccountAsync(value.InvitedBy, ct))
            throw State("The issuing bishop's authority must be current when the invitation is accepted.");
    }

    private Task<IReadOnlyList<Versioned<StaffAppointment>>> AppointmentsAsync(AppointmentScope context, CancellationToken ct)
        => records.CollectAsync<StaffAppointment>(context.Scope, "staffAppointment", ct);

    private async Task NoConflictAsync(AppointmentScope context, StaffAppointment candidate, CancellationToken ct)
    {
        foreach (var row in await AppointmentsAsync(context, ct))
        {
            var other = row.Value;
            if (other.Id == candidate.Id || !other.ReservesPeriod)
                continue;
            if (other.Role == candidate.Role && other.AccountId == candidate.AccountId
                && StaffAppointmentRules.Overlaps(candidate.EffectiveStart, candidate.EndsAt, other.EffectiveStart, other.EndsAt))
                throw State("This account already has a reserved appointment for the same role and overlapping period.");
            if (candidate.HasHeadPeriod && other.HasHeadPeriod && HeadOverlap(candidate, other))
                throw new DomainException("head_priest_conflict", "Another accepted or suspended head designation reserves an overlapping period.", FailureKind.Conflict);
        }
    }

    private static bool HeadOverlap(StaffAppointment first, StaffAppointment second)
    {
        var a = first.HeadStartsAt!.Value > first.EffectiveStart ? first.HeadStartsAt.Value : first.EffectiveStart;
        var b = second.HeadStartsAt!.Value > second.EffectiveStart ? second.HeadStartsAt.Value : second.EffectiveStart;
        return (first.HeadEndsAt is null || first.HeadEndsAt > a) && (second.HeadEndsAt is null || second.HeadEndsAt > b)
            && StaffAppointmentRules.Overlaps(a, first.HeadEndsAt, b, second.HeadEndsAt);
    }

    private HeadDesignationChange HeadChange(string id, StaffAppointment value, string reason, string evidence) => new()
    {
        Id = id,
        AppointmentId = value.Id,
        ParishId = value.ParishId!,
        PreviousStartsAt = value.HeadStartsAt,
        PreviousEndsAt = value.HeadEndsAt,
        RecordedBy = actor.AccountId,
        RecordedAt = clock.GetUtcNow(),
        Reason = Guard.Text(reason, "Head designation reason", 2000),
        EvidenceReference = Guard.Text(evidence, "Actual designation evidence", 500)
    };

    private Task<StaffAppointment> CommitHeadAsync(AppointmentScope context, Versioned<StaffAppointment> row, Operation operation,
        HeadDesignationChange change, string expected, CancellationToken ct) => records.CommitAsync(context.Scope, operation, "staff_appointment.head_changed", row.Value.Id,
            [context.Fence(), RecordChange.Replace(StaffAppointmentAccess.Key(row.Value.Id), "staffAppointment", row.Value, Versions.Require(expected)),
             RecordChange.Create("headChange:" + operation.Id, "headDesignationChange", change)], row.Value, ct, change.Reason);

    private StaffAppointmentDto View(StaffAppointment value, string name, bool evidence = false)
    {
        var now = clock.GetUtcNow();
        var status = value.Status;
        if (status == "Invited" && value.AcceptBy <= now || status is "Accepted" or "Suspended" && value.EndsAt <= now)
            status = "Expired";
        else if (status == "Accepted")
            status = value.IsEffective(now) ? "Active" : "Scheduled";
        return new StaffAppointmentDto
        {
            Id = value.Id,
            ArchdioceseId = value.ArchdioceseId,
            ParishId = value.ParishId,
            AccountId = value.AccountId,
            ScopeName = name,
            Role = value.Role,
            Allows = [.. value.Allows],
            Denies = [.. value.Denies],
            Status = status,
            Effective = value.IsEffective(now),
            Head = value.IsHead(now),
            StartsAt = value.StartsAt,
            EndsAt = value.EndsAt,
            AcceptBy = value.AcceptBy,
            ReviewDueAt = value.ReviewDueAt,
            ReviewOverdue = value.IsEffective(now) && value.ReviewDueAt <= now && (value.LastReviewedAt is null || value.LastReviewedAt < value.ReviewDueAt),
            InvitedBy = value.InvitedBy,
            InvitedAt = value.InvitedAt,
            RespondedAt = value.RespondedAt,
            LastReviewedAt = value.LastReviewedAt,
            HeadStartsAt = value.HeadStartsAt,
            HeadEndsAt = value.HeadEndsAt,
            Reason = value.Reason,
            Restrictions = value.Restrictions,
            LastActionReason = value.LastActionReason,
            EvidenceReference = evidence ? value.EvidenceReference : null,
            EvidenceKind = evidence ? value.EvidenceKind : null,
            EvidenceFileId = evidence ? value.EvidenceFileId : null,
            AccountName = value.AccountId.Length == 0 ? value.InviteeName : null,
            PendingEmail = value.AccountId.Length == 0 ? AppointmentCandidateService.Mask(value.InviteeEmail) : null
        };
    }

    private static DomainException Missing() => new("appointment_unavailable", "The appointment is unavailable.", FailureKind.NotFound);
    private static DomainException State(string message) => new("invalid_staff_appointment_state", message, FailureKind.Conflict);
}
