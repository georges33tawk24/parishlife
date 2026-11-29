// Purpose: checks that a super admin corrects a church's and an archdiocese's details and deletes only registrations that were never
// verified (owner, 29 November 2026: "CRUD for archdiocese and parishes"); anyone else is refused.
// Main tests: A_super_admin_corrects_details_and_deletes_only_unverified_registrations.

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
        var stale = await ArchVersion();
        await service.VerifyArchdioceseAsync(archdiocese.Id, new VerifyParishDto { OperationId = Guid.NewGuid(), Version = stale, EvidenceReference = "isolated verification" }, default);
        Assert.Equal("verified_archdiocese", (await Assert.ThrowsAsync<DomainException>(() => service.RemoveArchdioceseAsync(archdiocese.Id, Remove(stale), default))).Code);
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
}
