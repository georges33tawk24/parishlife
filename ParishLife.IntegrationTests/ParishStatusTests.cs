// Purpose: verifies the jurisdiction bishop's parish suspension, reinstatement and closure (O05) through real local services and storage.
// Main tests: only the bishop changes status; suspension blocks ordinary parish operations until reinstated; closure is final here; history
// stays; a super admin reads the version and changes the status (also of a church under no archdiocese) with no reason given.

using Microsoft.Extensions.DependencyInjection;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Organizations;
using ParishLife.Api.Services.People;
using ParishLife.IntegrationTests.Support;
using Xunit;

namespace ParishLife.IntegrationTests;

public class ParishStatusTests
{
    [Fact]
    public async Task Bishop_suspends_reinstates_and_closes_while_access_follows_and_history_stays()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var staff = await StaffAppointmentScenario.CreateAsync(f);
        await staff.ActivateOfficeAsync(["core", "office"]);
        var office = await staff.AcceptAsync(await staff.InviteAsync(f.Other, allows: [Permissions.PeopleRead]));
        var status = f.Services.GetRequiredService<ParishStatusService>();
        var people = f.Services.GetRequiredService<PeopleService>();

        f.AsAppointment(f.Other, office.Id);
        await people.ListAsync(staff.Parish, 10, null, default);
        await Assert.ThrowsAsync<DomainException>(() => ChangeAsync(f, status, staff, "suspend"));

        f.As(f.Nominee);
        Assert.Equal("invalid_parish_state", (await Assert.ThrowsAsync<DomainException>(() => ChangeAsync(f, status, staff, "reinstate"))).Code);
        Assert.Equal(ParishStatus.Suspended, (await ChangeAsync(f, status, staff, "suspend")).To);
        f.AsAppointment(f.Other, office.Id);
        Assert.Equal("parish_closed", (await Assert.ThrowsAsync<DomainException>(() => people.ListAsync(staff.Parish, 10, null, default))).Code);

        f.As(f.Nominee);
        await ChangeAsync(f, status, staff, "reinstate");
        f.AsAppointment(f.Other, office.Id);
        await people.ListAsync(staff.Parish, 10, null, default);

        f.As(f.Nominee);
        Assert.Equal(ParishStatus.Closed, (await ChangeAsync(f, status, staff, "close")).To);
        Assert.Equal("invalid_parish_state", (await Assert.ThrowsAsync<DomainException>(() => ChangeAsync(f, status, staff, "reinstate"))).Code);
        Assert.Equal(["suspend", "reinstate", "close"], (await status.HistoryAsync(staff.Parish, default)).Select(h => h.Action).ToArray());
        f.AsAppointment(f.Other, office.Id);
        await Assert.ThrowsAsync<DomainException>(() => people.ListAsync(staff.Parish, 10, null, default));
    }

    // Owner, 2 December 2026: suspending from Organizations said "The requested resource is unavailable": the screen read the parish through
    // the ordinary parish read, which refuses the bishop (no grant) and a super admin once the church is suspended. The status read gives
    // both the version; a super admin also handles a church under no archdiocese; the reason may be left out.
    [Fact]
    public async Task A_super_admin_reads_the_version_suspends_and_reinstates_with_no_reason_even_with_no_archdiocese()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var staff = await StaffAppointmentScenario.CreateAsync(f);
        var status = f.Services.GetRequiredService<ParishStatusService>();
        var parishes = f.Services.GetRequiredService<ParishService>();
        async Task<ParishStatusChangeDto> Change(string parish, string action)
        {
            f.Clock.Now = f.Clock.Now.AddMinutes(1);
            return await status.ChangeAsync(parish, new ParishStatusActionDto
            {
                OperationId = Guid.NewGuid(), Version = (await status.CurrentAsync(parish, default)).Version, Action = action
            }, default);
        }

        f.As(f.FirstAdmin);
        var suspended = await Change(staff.Parish, "suspend");
        Assert.Equal((ParishStatus.Suspended, "No reason given."), (suspended.To, suspended.Reason));
        Assert.Equal(ParishStatus.Suspended, (await status.CurrentAsync(staff.Parish, default)).Value.Status);
        Assert.Equal(ParishStatus.Verified, (await Change(staff.Parish, "reinstate")).To);

        // the bishop reads it the same way, though he holds no grant in the parish
        f.As(f.Nominee);
        Assert.Equal(staff.Parish, (await status.CurrentAsync(staff.Parish, default)).Value.Id);

        // a church under no archdiocese: a super admin only
        f.As(f.FirstAdmin);
        var independent = await parishes.RegisterAsync(new RegisterParishDto
        {
            OperationId = Guid.NewGuid(), Name = "Independent church", Locality = "Fixture", Contact = "+961 1 234 567 · +961 71 821 056"
        }, default);
        await parishes.VerifyAsync(independent.Id, new VerifyParishDto
        {
            OperationId = Guid.NewGuid(), Version = (await status.CurrentAsync(independent.Id, default)).Version, EvidenceReference = "isolated verification"
        }, default);
        Assert.Equal(ParishStatus.Suspended, (await Change(independent.Id, "suspend")).To);
        foreach (var other in new[] { f.Other, f.Nominee })
        {
            f.As(other);
            await Assert.ThrowsAnyAsync<DomainException>(() => status.CurrentAsync(independent.Id, default));
            await Assert.ThrowsAnyAsync<DomainException>(() => Change(independent.Id, "reinstate"));
        }
        f.AsRecovery(f.FirstAdmin);
        await Assert.ThrowsAnyAsync<DomainException>(() => status.CurrentAsync(independent.Id, default));
    }

    private static async Task<ParishStatusChangeDto> ChangeAsync(LocalBackendFixture f, ParishStatusService status, StaffAppointmentScenario staff, string action)
    {
        // The frozen test clock otherwise gives every change the same instant, and history is ordered by time.
        f.Clock.Now = f.Clock.Now.AddMinutes(1);
        return await status.ChangeAsync(staff.Parish, new ParishStatusActionDto
        {
            OperationId = Guid.NewGuid(), Version = (await staff.Parishes.GetAsync(staff.Parish, default))!.Version, Action = action, Reason = "Isolated bishop decision"
        }, default);
    }
}
