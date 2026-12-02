// Purpose: resolves the current actor's evidenced bishop authority from the authoritative archdiocese partition.
// Main functions: RequireBishopAsync and RequireBishopAppointmentAsync check current identity, lockout, MFA, exact scope and accepted office;
// a current super admin passes in the seated bishop's place, and RequireBishopAsync also where no bishop is seated yet.

using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Repositories.Organizations;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Interfaces.Services.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Accounts;

namespace ParishLife.Api.Authorization;

internal class ArchdioceseAuthority(IRecordTransactions records, IParishRepository organizations,
    MfaAccountAccess proof, ICurrentActor actor, TimeProvider clock, IPlatformAccess platform) : IArchdioceseAuthority
{
    // A current super admin also passes where no bishop is seated yet (owner, 29 November 2026: a new archdiocese's appointments and
    // "appoint a priest" refused the super admin with "The requested appointment or duty is unavailable in this scope"). Still checked:
    // MFA, a verified archdiocese, and the super admin role itself; acts that need the bishop's own appointment record
    // (RequireBishopAppointmentAsync) are unchanged.
    public async Task RequireBishopAsync(string archdioceseId, CancellationToken ct)
    {
        try
        {
            _ = await RequireBishopAppointmentAsync(archdioceseId, ct);
        }
        catch (DomainException) when (actor.ActingAppointmentId is null)
        {
            try
            { await proof.RequireMfaAsync(ct); }
            catch (DomainException) { throw Missing(); }
            if (!await platform.IsOperatorAsync(ct) || (await organizations.GetArchdioceseAsync(archdioceseId, ct))?.Value.Verified != true)
                throw Missing();
        }
    }

    public async Task<Versioned<BishopAppointment>> RequireBishopAppointmentAsync(string archdioceseId, CancellationToken ct)
    {
        try
        { await proof.RequireMfaAsync(ct); }
        catch (DomainException error) when (error.Kind == FailureKind.Forbidden) { throw Missing(); }
        if ((await organizations.GetArchdioceseAsync(archdioceseId, ct))?.Value.Verified != true)
            throw Missing();
        var scope = new RecordScope { Area = RecordArea.Archdiocese, OwnerId = archdioceseId };
        var seat = await records.ReadAsync<BishopSeat>(scope, "bishopSeat", ct);
        var appointment = seat is null ? null : await records.ReadAsync<BishopAppointment>(scope, "bishopAppointment:" + seat.Value.AppointmentId, ct);
        if (appointment is null || appointment.Value.ArchdioceseId != archdioceseId || !appointment.Value.IsEffective(clock.GetUtcNow()))
            throw Missing();
        // A current super admin may act in the seated bishop's place (owner, 28 November 2026: "god mode"); the act is recorded
        // under the super admin's own account.
        if (appointment.Value.AccountId != actor.AccountId && !await platform.IsOperatorAsync(ct))
            throw Missing();
        if (actor.ActingAppointmentId is { } selected && selected != appointment.Value.Id)
            throw Missing();
        return appointment;
    }

    private static DomainException Missing() => new("bishop_authority_required", "A current accepted bishop appointment and MFA are required in this archdiocese.", FailureKind.Forbidden);
}
