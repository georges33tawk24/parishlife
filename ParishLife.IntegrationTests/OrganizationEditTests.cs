// Purpose: checks that a super admin corrects a church's and an archdiocese's details, deletes church registrations only before
// verification (owner, 29 November 2026: "CRUD for archdiocese and parishes"), and deletes a duplicate archdiocese, verified or not,
// once its church has been moved to another (owner, 30 November 2026), also by a super admin who did not register it and with no reason
// (2 December 2026); anyone else is refused.
// Main tests: A_super_admin_corrects_details_and_deletes_only_unverified_registrations; An_archdiocese_whose_only_church_is_closed_is_deleted_and_the_church_keeps_its_history;
// A_duplicate_archdiocese_is_deleted_once_its_church_is_moved_to_the_other.

using Microsoft.Extensions.DependencyInjection;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Interfaces.Repositories.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Organizations;
using ParishLife.IntegrationTests.Support;
using Xunit;

namespace ParishLife.IntegrationTests;

public class OrganizationEditTests
{
    [Fact]
    public async Task A_super_admin_corrects_details_and_deletes_only_unverified_registrations()
    {
        await using var fixture = new LocalBackendFixture();
        await fixture.InitializeAsync();
        fixture.As(fixture.FirstAdmin);
        var service = fixture.Services.GetRequiredService<ParishService>();
        var repository = fixture.Services.GetRequiredService<IParishRepository>();
        async Task<Parish> Register(string name) => await service.RegisterAsync(new RegisterParishDto
        {
            OperationId = Guid.NewGuid(), Name = name, Locality = "Fixture", Contact = "Fixture representative"
        }, default);
        async Task<string> Version(string id) => (await repository.GetAsync(id, default))!.Version;
        UpdateOrganizationDto Edit(string version, string name) => new() { OperationId = Guid.NewGuid(), Version = version, Name = name, Locality = "Jounieh", Contact = "office@example.test" };
        RemoveOrganizationDto Remove(string version) => new() { OperationId = Guid.NewGuid(), Version = version, Reason = "Registered twice by mistake" };

        // details corrected, in place
        var church = await Register("Saint Chrbel");
        var fixedName = await service.UpdateAsync(church.Id, Edit(await Version(church.Id), "Saint Charbel"), default);
        Assert.Equal(("Saint Charbel", "Jounieh", "office@example.test"), (fixedName.Name, fixedName.Locality, fixedName.Contact));
        Assert.Equal("Saint Charbel", (await repository.GetAsync(church.Id, default))!.Value.Name);

        // a registration never verified is deleted with its grants; its audit stays (the receipt replays the same operation)
        var mistake = await Register("Registered twice");
        Assert.NotNull(await repository.GetGrantAsync(mistake.Id, fixture.FirstAdmin, default));
        await service.RemoveAsync(mistake.Id, Remove(await Version(mistake.Id)), default);
        Assert.Null(await repository.GetAsync(mistake.Id, default));
        Assert.Null(await repository.GetGrantAsync(mistake.Id, fixture.FirstAdmin, default));
        Assert.DoesNotContain(mistake.Id, await repository.GrantParishIdsAsync(fixture.FirstAdmin, default));

        // a verified church is closed instead, never deleted
        await service.VerifyAsync(church.Id, new VerifyParishDto { OperationId = Guid.NewGuid(), Version = await Version(church.Id), EvidenceReference = "isolated verification" }, default);
        var verifiedVersion = await Version(church.Id);
        Assert.Equal("verified_parish", (await Assert.ThrowsAsync<DomainException>(() => service.RemoveAsync(church.Id, Remove(verifiedVersion), default))).Code);

        // the same for archdioceses
        var archdiocese = await service.RegisterArchdioceseAsync(new RegisterArchdioceseDto { OperationId = Guid.NewGuid(), Name = "Archeparchy of Beirt", Locality = "Beirut" }, default);
        async Task<string> ArchVersion() => (await repository.GetArchdioceseAsync(archdiocese.Id, default))!.Version;
        Assert.Equal("Archeparchy of Beirut", (await service.UpdateArchdioceseAsync(archdiocese.Id, Edit(await ArchVersion(), "Archeparchy of Beirut"), default)).Name);
        Assert.Equal("Archeparchy of Beirut", await service.ArchdioceseNameAsync(archdiocese.Id, default)); // what a church's own pages show
        Assert.Null(await service.ArchdioceseNameAsync(null, default));
        var spare = await service.RegisterArchdioceseAsync(new RegisterArchdioceseDto { OperationId = Guid.NewGuid(), Name = "Spare", Locality = "Fixture" }, default);
        await service.RemoveArchdioceseAsync(spare.Id, Remove((await repository.GetArchdioceseAsync(spare.Id, default))!.Version), default);
        Assert.Null(await repository.GetArchdioceseAsync(spare.Id, default));

        // nobody else may do either
        var other = await Register("Another registration");
        fixture.As(fixture.Other);
        await Assert.ThrowsAsync<DomainException>(() => service.UpdateAsync(church.Id, Edit("v", "Taken over"), default));
        await Assert.ThrowsAsync<DomainException>(() => service.RemoveAsync(other.Id, Remove("v"), default));
        await Assert.ThrowsAsync<DomainException>(() => service.UpdateArchdioceseAsync(archdiocese.Id, Edit("v", "Taken over"), default));
        fixture.As(fixture.FirstAdmin);
        Assert.Equal("Saint Charbel", (await repository.GetAsync(church.Id, default))!.Value.Name);
        Assert.NotNull(await repository.GetAsync(other.Id, default));
    }

    [Fact]
    public async Task A_duplicate_archdiocese_is_deleted_once_its_church_is_moved_to_the_other()
    {
        await using var fixture = new LocalBackendFixture();
        await fixture.InitializeAsync();
        fixture.As(fixture.FirstAdmin);
        var service = fixture.Services.GetRequiredService<ParishService>();
        var jurisdiction = fixture.Services.GetRequiredService<ParishJurisdictionService>();
        var repository = fixture.Services.GetRequiredService<IParishRepository>();
        async Task<Archdiocese> Verified(string name)
        {
            var made = await service.RegisterArchdioceseAsync(new RegisterArchdioceseDto { OperationId = Guid.NewGuid(), Name = name, Locality = "Beirut" }, default);
            await service.VerifyArchdioceseAsync(made.Id, new VerifyParishDto
            {
                OperationId = Guid.NewGuid(), Version = (await repository.GetArchdioceseAsync(made.Id, default))!.Version, EvidenceReference = "isolated verification"
            }, default);
            return made;
        }
        var original = await Verified("Maronite Archdiocese of Beirut");
        var duplicate = await Verified("Maronite Archeparchy of Beirut");
        var church = await service.RegisterAsync(new RegisterParishDto
        {
            OperationId = Guid.NewGuid(), Name = "Test Parish", Locality = "Beirut", Contact = "Fixture representative", ArchdioceseId = Guid.Parse(duplicate.Id)
        }, default);
        RemoveOrganizationDto Remove(string version) => new() { OperationId = Guid.NewGuid(), Version = version, Reason = "Registered twice" };
        async Task<string> DuplicateVersion() => (await repository.GetArchdioceseAsync(duplicate.Id, default))!.Version;

        // a church still under it: refused, and nothing changes
        var duplicateVersion = await DuplicateVersion();
        Assert.Equal("archdiocese_in_use", (await Assert.ThrowsAsync<DomainException>(() => service.RemoveArchdioceseAsync(duplicate.Id, Remove(duplicateVersion), default))).Code);
        Assert.NotNull(await repository.GetArchdioceseAsync(duplicate.Id, default));

        // the church moves in one step, with the password and authenticator code; not to where it already is, and not by anyone else
        MoveParishJurisdictionDto Move(string version, string to) => new()
        {
            OperationId = Guid.NewGuid(), Version = version, ArchdioceseId = Guid.Parse(to), Reason = "Same archdiocese registered twice",
            CurrentPassword = "isolated-fixture-long-password", CurrentCode = RealIdentityWorkflowTests.FixtureCode()
        };
        async Task<string> ChurchVersion() => (await repository.GetAsync(church.Id, default))!.Version;
        var churchVersion = await ChurchVersion();
        fixture.As(fixture.Other);
        await Assert.ThrowsAsync<DomainException>(() => jurisdiction.MoveAsync(church.Id, Move(churchVersion, original.Id), default));
        fixture.As(fixture.FirstAdmin);
        Assert.Equal("invalid_input", (await Assert.ThrowsAsync<DomainException>(() => jurisdiction.MoveAsync(church.Id, Move(churchVersion, duplicate.Id), default))).Code);
        var moved = await jurisdiction.MoveAsync(church.Id, Move(await ChurchVersion(), original.Id), default);
        Assert.Equal(("Accepted", original.Id), (moved.Status, moved.ArchdioceseId));
        var placed = (await repository.GetAsync(church.Id, default))!.Value;
        Assert.Equal((original.Id, moved.Id, ParishStatus.Verified), (placed.JurisdictionArchdioceseId, placed.JurisdictionProposalId, placed.Status));

        // now nothing depends on the duplicate: deleted, though verified, by the other super admin, who did not register it and gives no
        // reason (owner, 2 December 2026: deleting it said "The requested resource is unavailable", since only its registrar could read it)
        fixture.As(fixture.SecondAdmin);
        var read = await service.GetArchdioceseAsync(duplicate.Id, default);
        await service.RemoveArchdioceseAsync(duplicate.Id, new RemoveOrganizationDto { OperationId = Guid.NewGuid(), Version = read.Version }, default);
        fixture.As(fixture.Other);
        await Assert.ThrowsAsync<DomainException>(() => service.GetArchdioceseAsync(original.Id, default));
        fixture.As(fixture.FirstAdmin);
        Assert.Null(await repository.GetArchdioceseAsync(duplicate.Id, default));
        Assert.NotNull(await repository.GetArchdioceseAsync(original.Id, default));
        Assert.Equal("archdiocese_in_use", (await Assert.ThrowsAsync<DomainException>(async () =>
            await service.RemoveArchdioceseAsync(original.Id, Remove((await repository.GetArchdioceseAsync(original.Id, default))!.Version), default))).Code);
    }

    // Owner, 10 December 2026: an archdiocese whose only church was closed could not be deleted, and a closed church cannot be moved.
    // A closed church no longer holds it; an open one still does, and the closed church keeps naming the archdiocese it was under.
    [Fact]
    public async Task An_archdiocese_whose_only_church_is_closed_is_deleted_and_the_church_keeps_its_history()
    {
        await using var fixture = new LocalBackendFixture();
        await fixture.InitializeAsync();
        fixture.As(fixture.FirstAdmin);
        var service = fixture.Services.GetRequiredService<ParishService>();
        var status = fixture.Services.GetRequiredService<ParishStatusService>();
        var repository = fixture.Services.GetRequiredService<IParishRepository>();
        var arch = await service.RegisterArchdioceseAsync(new RegisterArchdioceseDto { OperationId = Guid.NewGuid(), Name = "Unwanted archdiocese", Locality = "Beirut" }, default);
        await service.VerifyArchdioceseAsync(arch.Id, new VerifyParishDto
        {
            OperationId = Guid.NewGuid(), Version = (await repository.GetArchdioceseAsync(arch.Id, default))!.Version, EvidenceReference = "isolated verification"
        }, default);
        var church = await service.RegisterAsync(new RegisterParishDto
        {
            OperationId = Guid.NewGuid(), Name = "Closed Parish", Locality = "Beirut", Contact = "Fixture representative", ArchdioceseId = Guid.Parse(arch.Id)
        }, default);
        async Task<string> ChurchVersion() => (await repository.GetAsync(church.Id, default))!.Version;
        Assert.Equal(ParishStatus.Verified, (await repository.GetAsync(church.Id, default))!.Value.Status); // a super admin's registration starts verified
        async Task<string> ArchVersion() => (await repository.GetArchdioceseAsync(arch.Id, default))!.Version;
        RemoveOrganizationDto Remove(string version) => new() { OperationId = Guid.NewGuid(), Version = version, Reason = "Not wanted" };

        // open: still refused
        Assert.Equal("archdiocese_in_use", (await Assert.ThrowsAsync<DomainException>(async () => await service.RemoveArchdioceseAsync(arch.Id, Remove(await ArchVersion()), default))).Code);

        // closed: deleted, and the church still names it
        await status.ChangeAsync(church.Id, new ParishStatusActionDto { OperationId = Guid.NewGuid(), Version = await ChurchVersion(), Action = "close", Reason = "Isolated closure" }, default);
        await service.RemoveArchdioceseAsync(arch.Id, Remove(await ArchVersion()), default);
        Assert.Null(await repository.GetArchdioceseAsync(arch.Id, default));
        var kept = (await repository.GetAsync(church.Id, default))!.Value;
        Assert.Equal(ParishStatus.Closed, kept.Status);
        Assert.True(kept.JurisdictionArchdioceseId == arch.Id || kept.RegisteredArchdioceseId == arch.Id);
    }
}
