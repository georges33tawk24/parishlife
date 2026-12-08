// Purpose: records factual parish jurisdiction through its representative proposal and actual bishop decision, independent of commercial association. The bishop or a ParishLife super admin decides (owner decision, 23 November 2026).
// Main functions: ProposeAsync (the parish's representative, or a super admin), DecideAsync, MoveAsync (a super admin moves a placed
// church to another archdiocese), GetAsync, PendingAsync (the proposals still waiting, for whoever may see them); conditional
// parish/proposal writes preserve existing grants, payer and coverage.

using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Repositories.Organizations;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Interfaces.Services.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Accounts;

namespace ParishLife.Api.Services.Organizations;

public class ParishJurisdictionService(IRecordTransactions records, IParishRepository parishes, ICurrentActor actor,
    IArchdioceseAuthority bishops, MfaAccountAccess proof, TimeProvider clock, IPlatformAccess platform)
{
    private static string Key(string id) => "jurisdictionProposal:" + id;

    public async Task<ParishJurisdictionProposalDto> ProposeAsync(string parishId, ProposeParishJurisdictionDto request, CancellationToken ct)
    {
        await proof.RequireMfaAsync(ct);
        var parish = await parishes.GetAsync(parishId, ct) ?? throw Missing();
        // the parish's representative, or a super admin placing it directly (owner, 29 November 2026: "simpler")
        if (actor.ActingAppointmentId is not null || parish.Value.OwnerAccountId != actor.AccountId && !await platform.IsOperatorAsync(ct))
            throw Missing();
        var arch = Guard.Id(request.ArchdioceseId);
        if ((await parishes.GetArchdioceseAsync(arch, ct))?.Value.Verified != true)
            throw new DomainException("organization_unavailable", "Select a verified registered archdiocese.");
        var operation = actor.CreateOperation(request.OperationId, request, clock, "jurisdiction:" + parishId);
        if (await records.ReplayAsync<ParishJurisdictionProposal>(RecordScopes.Parish(parishId), operation, ct) is { } prior)
            return View(prior);
        if (parish.Value.Status != ParishStatus.Verified || parish.Value.JurisdictionArchdioceseId is not null)
            throw new DomainException("jurisdiction_review_required", "Use verified representative setup for a first jurisdiction; reassignment requires its separate reviewed process.", FailureKind.Conflict);
        var value = new ParishJurisdictionProposal
        {
            Id = operation.Id,
            ParishId = parishId,
            ArchdioceseId = arch,
            ProposedBy = actor.AccountId,
            ProposedAt = clock.GetUtcNow(),
            Reason = Guard.Text(request.Reason, "Reason", 2000),
            EvidenceReference = Guard.Text(request.EvidenceReference, "Actual jurisdiction/adoption evidence", 500)
        };
        return View(await records.CommitAsync(RecordScopes.Parish(parishId), operation, "jurisdiction.proposed", value.Id,
            [RecordChange.Replace("parish", "parish", parish.Value, Versions.Require(request.Version)),
             RecordChange.Create(Key(value.Id), "jurisdictionProposal", value)], value, ct, value.Reason));
    }

    public async Task<ParishJurisdictionProposalDto> DecideAsync(string parishId, string id, DecideParishJurisdictionDto request, CancellationToken ct)
    {
        if (request.Accept is null)
            throw new DomainException("decision_required", "Explicitly accept or decline the jurisdiction proposal.");
        var row = await ReadAsync(parishId, id, ct);
        // The archdiocese's bishop, or a ParishLife super admin in the bishop's place (owner decision, 23 November 2026).
        string? bishop = null;
        try { bishop = (await bishops.RequireBishopAppointmentAsync(row.Value.ArchdioceseId, ct)).Value.Id; }
        catch (DomainException e) when (e.Kind is FailureKind.Forbidden or FailureKind.NotFound) { await platform.RequireOperatorAsync(ct); }
        var user = await proof.RequireMfaAsync(ct);
        await proof.PasswordOrFreshSignInAsync(user, request.CurrentPassword, ct);
        await proof.AuthenticatorAsync(user, request.CurrentCode);
        var operation = Operation.Create(request.OperationId, actor.AccountId,
            new { Kind = "jurisdiction.decide", ParishId = parishId, ProposalId = id, request.Version, request.Accept, request.Reason },
            clock, actingAppointmentId: bishop);
        if (await records.ReplayAsync<ParishJurisdictionProposal>(RecordScopes.Parish(parishId), operation, ct) is { } prior)
            return View(prior);
        var parish = await parishes.GetAsync(parishId, ct) ?? throw Missing();
        if (row.Value.Status != "Pending" || parish.Value.Status != ParishStatus.Verified || parish.Value.JurisdictionArchdioceseId is not null)
            throw new DomainException("jurisdiction_review_required", "This first-jurisdiction proposal can no longer be decided.", FailureKind.Conflict);
        // an archdiocese deleted since the proposal was made cannot receive the church
        if (request.Accept.Value && (await parishes.GetArchdioceseAsync(row.Value.ArchdioceseId, ct))?.Value.Verified != true)
            throw new DomainException("organization_unavailable", "That archdiocese is no longer registered; decline this proposal.", FailureKind.Conflict);
        var value = row.Value;
        value.Status = request.Accept.Value ? "Accepted" : "Declined";
        value.DecidedBy = actor.AccountId;
        value.DecidedAt = clock.GetUtcNow();
        value.DecisionReason = Guard.Text(request.Reason, "Decision reason", 2000);
        if (request.Accept.Value)
        {
            parish.Value.JurisdictionArchdioceseId = value.ArchdioceseId;
            parish.Value.JurisdictionProposalId = value.Id;
        }
        return View(await records.CommitAsync(RecordScopes.Parish(parishId), operation, "jurisdiction.decided", id,
            [RecordChange.Replace("parish", "parish", parish.Value, parish.Version),
             RecordChange.Replace(Key(id), "jurisdictionProposal", value, Versions.Require(request.Version))], value, ct, value.DecisionReason));
    }

    // A super admin moves a church already under an archdiocese to another one, in one step (owner, 30 November 2026: two identical
    // archdioceses could not be merged, because a placed church could not leave). The same proof as a placement decision: current
    // password and authenticator code, never part of the operation. The move is kept as an accepted proposal, so the history shows it.
    public async Task<ParishJurisdictionProposalDto> MoveAsync(string parishId, MoveParishJurisdictionDto request, CancellationToken ct)
    {
        await platform.RequireOperatorAsync(ct);
        var user = await proof.RequireMfaAsync(ct);
        await proof.PasswordOrFreshSignInAsync(user, request.CurrentPassword, ct);
        await proof.AuthenticatorAsync(user, request.CurrentCode);
        var arch = Guard.Id(request.ArchdioceseId);
        var operation = Operation.Create(request.OperationId, actor.AccountId,
            new { Kind = "jurisdiction.move", ParishId = parishId, request.Version, ArchdioceseId = arch, request.Reason }, clock);
        if (await records.ReplayAsync<ParishJurisdictionProposal>(RecordScopes.Parish(parishId), operation, ct) is { } prior)
            return View(prior);
        if ((await parishes.GetArchdioceseAsync(arch, ct))?.Value.Verified != true)
            throw new DomainException("organization_unavailable", "Select a verified registered archdiocese.");
        var parish = await parishes.GetAsync(parishId, ct) ?? throw Missing();
        var from = parish.Value.JurisdictionArchdioceseId;
        if (parish.Value.Status != ParishStatus.Verified || from is null)
            throw new DomainException("jurisdiction_review_required", "Only a verified church already under an archdiocese is moved; place it first.", FailureKind.Conflict);
        if (from == arch)
            throw new DomainException("invalid_input", "The church is already under this archdiocese.");
        var now = clock.GetUtcNow();
        var reason = Guard.Text(request.Reason, "Reason", 2000);
        var value = new ParishJurisdictionProposal
        {
            Id = operation.Id, ParishId = parishId, ArchdioceseId = arch, ProposedBy = actor.AccountId, ProposedAt = now, Reason = reason,
            EvidenceReference = "Moved by a ParishLife super admin from archdiocese " + from,
            Status = "Accepted", DecidedBy = actor.AccountId, DecidedAt = now, DecisionReason = reason
        };
        parish.Value.JurisdictionArchdioceseId = arch;
        parish.Value.JurisdictionProposalId = value.Id;
        return View(await records.CommitAsync(RecordScopes.Parish(parishId), operation, "jurisdiction.moved", value.Id,
            [RecordChange.Replace("parish", "parish", parish.Value, Versions.Require(request.Version)),
             RecordChange.Create(Key(value.Id), "jurisdictionProposal", value)], value, ct, reason));
    }

    public async Task<Versioned<ParishJurisdictionProposalDto>> GetAsync(string parishId, string id, CancellationToken ct)
    {
        var row = await ReadAsync(parishId, id, ct);
        var parish = await parishes.GetAsync(parishId, ct) ?? throw Missing();
        await proof.RequireMfaAsync(ct);
        if (parish.Value.OwnerAccountId != actor.AccountId)
        {
            try
            { await bishops.RequireBishopAsync(row.Value.ArchdioceseId, ct); }
            catch (DomainException error) when (error.Kind is FailureKind.Forbidden or FailureKind.NotFound)
            {
                try { await platform.RequireOperatorAsync(ct); }
                catch (DomainException) { throw Missing(); }
            }
        }
        return new Versioned<ParishJurisdictionProposalDto> { Value = View(row.Value), Version = row.Version };
    }

    // The proposals of this parish still waiting for a decision, so the screen offers Accept/Decline instead of asking for a reference:
    // the representative and a super admin see them all; a bishop sees those addressed to his archdiocese.
    public async Task<IReadOnlyList<Versioned<ParishJurisdictionProposalDto>>> PendingAsync(string parishId, CancellationToken ct)
    {
        await proof.RequireMfaAsync(ct);
        var parish = await parishes.GetAsync(parishId, ct) ?? throw Missing();
        var rows = (await records.CollectAsync<ParishJurisdictionProposal>(RecordScopes.Parish(parishId), "jurisdictionProposal", ct, 50))
            .Where(row => row.Value.Status == "Pending" && row.Value.ParishId == parishId).ToList();
        if (parish.Value.OwnerAccountId != actor.AccountId && !await platform.IsOperatorAsync(ct))
        {
            var mine = new List<Versioned<ParishJurisdictionProposal>>();
            foreach (var row in rows)
            {
                try { await bishops.RequireBishopAppointmentAsync(row.Value.ArchdioceseId, ct); mine.Add(row); }
                catch (DomainException error) when (error.Kind is FailureKind.Forbidden or FailureKind.NotFound) { }
            }
            // nothing addressed to this account: as for a stranger, the parish's proposals do not exist for it
            rows = mine.Count > 0 ? mine : throw Missing();
        }
        return rows.Select(row => new Versioned<ParishJurisdictionProposalDto> { Value = View(row.Value), Version = row.Version }).ToList();
    }

    private async Task<Versioned<ParishJurisdictionProposal>> ReadAsync(string parishId, string id, CancellationToken ct)
    {
        var row = await records.ReadAsync<ParishJurisdictionProposal>(RecordScopes.Parish(parishId), Key(id), ct) ?? throw Missing();
        if (row.Value.Id != id || row.Value.ParishId != parishId)
            throw Missing();
        return row;
    }

    private static ParishJurisdictionProposalDto View(ParishJurisdictionProposal value) => new()
    {
        Id = value.Id,
        ParishId = value.ParishId,
        ArchdioceseId = value.ArchdioceseId,
        Status = value.Status,
        Reason = value.Reason,
        ProposedBy = value.ProposedBy,
        ProposedAt = value.ProposedAt,
        DecidedBy = value.DecidedBy,
        DecidedAt = value.DecidedAt,
        DecisionReason = value.DecisionReason,
        EvidenceReference = value.EvidenceReference
    };

    private static DomainException Missing() => new("jurisdiction_proposal_unavailable", "The jurisdiction proposal is unavailable.", FailureKind.NotFound);
}
