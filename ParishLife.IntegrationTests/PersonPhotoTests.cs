// Purpose: verifies person profile photos through the real local services and storage: a small JPEG data URL is stored and read back,
// anything else is refused, a stranger reads nothing, and removing it brings the initials back.
// Main test: A_photo_is_set_read_and_removed.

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
}
