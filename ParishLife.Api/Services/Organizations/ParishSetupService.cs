// Purpose: reads how far a church's setup has come (owner, 29 November 2026: "the things done in green, the things not done in red;
// when all is done the setup is green"), for the church's managers and super admins.
// Main functions: GetAsync (one bounded read per step: the parish root, coverage, location, public profile, staff appointments,
// ministries and people; nothing is written).

using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Repositories.Organizations;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Interfaces.Services.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Publishing;

namespace ParishLife.Api.Services.Organizations;

public class ParishSetupService(IParishAccess access, IParishRepository parishes, IRecordTransactions records, TimeProvider clock)
{
    public async Task<ParishSetupDto> GetAsync(string parishId, CancellationToken ct)
    {
        var parish = (await access.RequireAsync(parishId, Permissions.ParishManage, ct)).Value;
        var now = clock.GetUtcNow();
        var scope = RecordScopes.Parish(parishId);
        var coverage = await parishes.GetCoveragesAsync(parishId, ct);
        var location = await records.ReadAsync<ParishLocation>(scope, ParishLocationService.Key, ct);
        var profile = await records.ReadAsync<ParishProfile>(scope, ParishProfileService.Key, ct);
        var priests = (await records.CollectAsync<StaffAppointment>(scope, "staffAppointment", ct, 200))
            .Select(row => row.Value).Where(a => a.Role == StaffAppointmentRole.Priest && a.ParishId == parishId && a.IsEffective(now)).ToList();
        var ministries = await records.CollectAsync<Ministry>(scope, "ministry", ct, 1);
        var people = await records.CollectAsync<Person>(scope, "person", ct, 1);
        var setup = new ParishSetupDto
        {
            Verified = parish.Status == ParishStatus.Verified,
            Placed = parish.JurisdictionArchdioceseId is not null,
            Modules = coverage.Any(c => c.StartsAt <= now && now < c.EndsAt && c.Modules.Length > 0),
            Location = location is not null,
            Published = profile?.Value.Published is not null,
            Priest = priests.Count > 0,
            PriestInCharge = priests.Any(a => a.AccountId == parish.OwnerAccountId),
            Ministries = ministries.Count > 0,
            Parishioners = people.Count > 0
        };
        setup.Complete = setup is { Verified: true, Placed: true, Modules: true, Location: true, Published: true, Priest: true, PriestInCharge: true,
            Ministries: true, Parishioners: true };
        return setup;
    }
}
