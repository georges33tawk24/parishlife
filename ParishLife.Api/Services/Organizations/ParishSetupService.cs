// Purpose: reads how far a church's setup has come (owner, 29 November 2026: "the things done in green, the things not done in red;
// when all is done the setup is green"), for the church's managers and super admins.
// Main functions: GetAsync (one bounded read per step: the parish root, coverage, location, public profile, staff appointments,
// office grants, ministries and people; nothing is written).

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
        var priests = (await records.CollectAsync<StaffAppointment>(scope, "staffAppointment", ct))
            .Select(row => row.Value).Where(a => a.Role == StaffAppointmentRole.Priest && a.ParishId == parishId && a.IsEffective(now)).ToList();
        // one row is enough to know there are some (CollectAsync refuses more than its maximum: a church with two parishioners got a 400)
        var ministries = (await records.PageAsync<Ministry>(scope, "ministry", 1, null, ct)).Items;
        var people = (await records.PageAsync<Person>(scope, "person", 1, null, ct)).Items;
        // office helpers: a current grant held by anyone but the controlling owner (the first page is plenty to know)
        var helpers = (await records.PageAsync<AccessGrant>(scope, "grant", 50, null, ct)).Items.Select(row => row.Value)
            .Any(g => !g.Revoked && g.AccountId != parish.OwnerAccountId && g.StartsAt <= now && (g.EndsAt is null || g.EndsAt > now) && g.Allows.Length > 0);
        var setup = new ParishSetupDto
        {
            Verified = parish.Status == ParishStatus.Verified,
            Placed = parish.JurisdictionArchdioceseId is not null,
            Modules = coverage.Any(c => c.StartsAt <= now && now < c.EndsAt && c.Modules.Length > 0),
            Location = location is not null,
            Published = profile?.Value.Published is not null,
            Priest = priests.Count > 0,
            PriestInCharge = priests.Any(a => a.AccountId == parish.OwnerAccountId),
            OfficeAccess = helpers,
            Ministries = ministries.Count > 0,
            Parishioners = people.Count > 0
        };
        setup.Complete = setup is { Verified: true, Placed: true, Modules: true, Location: true, Published: true, Priest: true, PriestInCharge: true,
            Ministries: true, Parishioners: true };
        return setup;
    }
}
