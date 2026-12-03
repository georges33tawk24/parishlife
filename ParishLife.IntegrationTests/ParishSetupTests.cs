// Purpose: checks the green/red church setup checklist (owner, 29 November 2026): a newly verified church shows Verified and nothing
// else done, a helper's office access shows, and a stranger cannot read any of it.
// Main tests: A_new_church_shows_what_is_done_and_strangers_see_nothing.

using Microsoft.Extensions.DependencyInjection;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Interfaces.Repositories.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Organizations;
using ParishLife.IntegrationTests.Support;
using Xunit;

namespace ParishLife.IntegrationTests;

public class ParishSetupTests
{
    [Fact]
    public async Task A_new_church_shows_what_is_done_and_strangers_see_nothing()
    {
        await using var fixture = new LocalBackendFixture();
        await fixture.InitializeAsync();
        fixture.As(fixture.FirstAdmin);
        var parishes = fixture.Services.GetRequiredService<ParishService>();
        var repository = fixture.Services.GetRequiredService<IParishRepository>();
        var setup = fixture.Services.GetRequiredService<ParishSetupService>();
        var parish = await parishes.RegisterAsync(new RegisterParishDto
        {
            OperationId = Guid.NewGuid(), Name = "Isolated setup parish", Locality = "Fixture", Contact = "Fixture representative"
        }, default);
        await parishes.VerifyAsync(parish.Id, new VerifyParishDto
        {
            OperationId = Guid.NewGuid(), Version = (await repository.GetAsync(parish.Id, default))!.Version, EvidenceReference = "isolated verification"
        }, default);

        var state = await setup.GetAsync(parish.Id, default);
        Assert.True(state.Verified);
        Assert.False(state.Placed || state.Modules || state.Location || state.Published || state.Priest || state.PriestInCharge || state.Ministries
            || state.Parishioners || state.OfficeAccess || state.Complete);

        // a helper given office access marks the office step done (2 December 2026); the owner's own grant does not count
        var helper = await fixture.CreateVerifiedStaffAsync();
        fixture.As(fixture.FirstAdmin);
        await parishes.GrantAsync(parish.Id, new GrantAccessDto
        {
            OperationId = Guid.NewGuid(), Version = (await repository.GetAsync(parish.Id, default))!.Version,
            AccountId = Guid.Parse(helper), Allows = [Permissions.PeopleRead], StartsAt = fixture.Clock.Now
        }, default);
        Assert.True((await setup.GetAsync(parish.Id, default)).OfficeAccess);

        fixture.As(fixture.Other);
        Assert.Equal(FailureKind.NotFound, (await Assert.ThrowsAsync<DomainException>(() => setup.GetAsync(parish.Id, default))).Kind);
    }
}
