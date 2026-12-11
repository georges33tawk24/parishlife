// Purpose: finds the archdioceses whose bishop named the signed-in account a calendar delegate or the billing representative. It only says
// where those duties are; every action checks them again (LiturgicalCalendarService, PayerTransferService).
// Main function: MineAsync (nothing without an authenticator sign-in or in a selected appointment, as those duties need neither).

using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Interfaces.Repositories.Administration;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Accounts;
using ParishLife.Api.Services.Scheduling;

namespace ParishLife.Api.Services.Organizations;

public class ArchdioceseDutyService(IPlatformDirectory directory, IRecordTransactions records, MfaAccountAccess proof, ICurrentActor actor)
{
    public async Task<IReadOnlyList<ArchdioceseDutyDto>> MineAsync(CancellationToken ct)
    {
        if (actor.ActingAppointmentId is not null)
            return [];
        try { await proof.RequireMfaAsync(ct); }
        catch (DomainException error) when (error.Kind == FailureKind.Forbidden) { return []; }
        var mine = new List<ArchdioceseDutyDto>();
        foreach (var org in (await directory.ArchdiocesesAsync(ct)).Select(r => r.Value).Where(a => a.Verified))
        {
            var delegates = await records.ReadAsync<LiturgicalDelegates>(RecordScopes.Archdiocese(org.Id), LiturgicalCalendarService.DelegatesKey, ct);
            var duty = new ArchdioceseDutyDto
            {
                ArchdioceseId = org.Id, Name = org.Name, CalendarDelegate = delegates?.Value.AccountIds.Contains(actor.AccountId) == true,
                BillingRepresentative = org.BillingRepresentativeAccountId == actor.AccountId
            };
            if (duty.CalendarDelegate || duty.BillingRepresentative)
                mine.Add(duty);
        }
        return mine;
    }
}
