// Purpose: verifies person profile photos through the real local services and storage: a small JPEG data URL is stored and read back,
// anything else is refused, a stranger reads nothing, and removing it brings the initials back.
// Also: a record created by mistake is deleted for good; one with a sacrament case is kept (archive instead).
// Main tests: A_photo_is_set_read_and_removed, Only_a_record_with_nothing_linked_is_deleted.

using Microsoft.Extensions.DependencyInjection;
using ParishLife.Api.DTOs.People;
using ParishLife.Api.Models;
using ParishLife.Api.Services.People;
using ParishLife.IntegrationTests.Support;
using Xunit;

namespace ParishLife.IntegrationTests;

public class PersonPhotoTests
{
    [Fact]
    public async Task A_photo_is_set_read_and_removed()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var s = await IndependentParishScenario.CreateAsync(f);
        var photos = f.Services.GetRequiredService<PersonPhotoService>();
        f.As(f.FirstAdmin);
        var person = await f.Services.GetRequiredService<PeopleService>().CreateAsync(s.Parish, new CreatePersonDto
        {
            OperationId = Guid.NewGuid(), GivenName = "Isolated", FamilyName = "Parishioner", BirthDate = new DateOnly(1990, 1, 1)
        }, default);
        var jpeg = "data:image/jpeg;base64," + Convert.ToBase64String([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10]);

        await Assert.ThrowsAsync<DomainException>(() => photos.SaveAsync(s.Parish, person.Id,
            new SavePersonPhotoDto { OperationId = Guid.NewGuid(), Image = "data:image/jpeg;base64," + Convert.ToBase64String("%PDF-1.7"u8.ToArray()) }, default));
        await photos.SaveAsync(s.Parish, person.Id, new SavePersonPhotoDto { OperationId = Guid.NewGuid(), Image = jpeg }, default);
        Assert.Equal(jpeg, (await photos.ReadAsync(s.Parish, [person.Id], default))[person.Id]);

        f.As(await f.CreateVerifiedStaffAsync());
        await Assert.ThrowsAsync<DomainException>(() => photos.ReadAsync(s.Parish, [person.Id], default));

        f.As(f.FirstAdmin);
        await photos.RemoveAsync(s.Parish, person.Id, new RemovePersonPhotoDto { OperationId = Guid.NewGuid() }, default);
        Assert.Empty(await photos.ReadAsync(s.Parish, [person.Id], default));
    }

    [Fact]
    public async Task Only_a_record_with_nothing_linked_is_deleted()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var s = await IndependentParishScenario.CreateAsync(f);
        var people = f.Services.GetRequiredService<PeopleService>();
        f.As(f.FirstAdmin);
        async Task<Person> Create(string given) => await people.CreateAsync(s.Parish, new CreatePersonDto
        {
            OperationId = Guid.NewGuid(), GivenName = given, FamilyName = "Mistake", BirthDate = new DateOnly(1990, 1, 1)
        }, default);
        var wrong = await Create("Entered");
        var version = (await people.GetAsync(s.Parish, wrong.Id, default)).Version;
        Assert.Equal("invalid_input", (await Assert.ThrowsAsync<DomainException>(() => people.EraseAsync(s.Parish, wrong.Id,
            new ErasePersonDto { OperationId = Guid.NewGuid(), Version = version, ConfirmName = "Someone Else" }, default))).Code);
        await people.EraseAsync(s.Parish, wrong.Id, new ErasePersonDto { OperationId = Guid.NewGuid(), Version = version, ConfirmName = "Entered Mistake" }, default);
        await Assert.ThrowsAsync<DomainException>(() => people.GetAsync(s.Parish, wrong.Id, default));

        var kept = await Create("Baptised");
        await f.Services.GetRequiredService<ParishLife.Api.Services.Sacraments.SacramentService>().CreateAsync(s.Parish, new ParishLife.Api.DTOs.Sacraments.CreateSacramentDto
        {
            OperationId = Guid.NewGuid(), Sacrament = "Anointing", SubjectPersonId = Guid.Parse(kept.Id), Facts = new()
        }, default);
        Assert.Equal("person_linked", (await Assert.ThrowsAsync<DomainException>(async () => await people.EraseAsync(s.Parish, kept.Id,
            new ErasePersonDto { OperationId = Guid.NewGuid(), Version = (await people.GetAsync(s.Parish, kept.Id, default)).Version, ConfirmName = "Baptised Mistake" }, default))).Code);
    }
}
