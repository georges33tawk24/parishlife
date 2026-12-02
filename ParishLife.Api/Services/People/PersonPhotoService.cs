// Purpose: a person's profile photo in the parish register (owner, 28 November 2026: adding a photo said "not connected" and Remove
// did nothing). The portal crops and scales the picture to a 192-pixel square JPEG; the API checks it is a JPEG and small, and keeps it as a
// data URL beside the person (record personPhoto:{personId}).
// Main functions: SaveAsync and RemoveAsync (people.write, MFA), ReadAsync (people.read: the photos of up to 100 people at once).

using ParishLife.Api.DTOs.People;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Interfaces.Services.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Accounts;

namespace ParishLife.Api.Services.People;

public class PersonPhotoService(IRecordTransactions records, IParishAccess access, ICurrentActor actor, MfaAccountAccess proof, TimeProvider clock)
{
    private const string Prefix = "data:image/jpeg;base64,";
    internal const int MaximumBytes = 90 * 1024;
    private static string Key(string person) => "personPhoto:" + person;
    private static DomainException Missing() => new("resource_not_found", "The requested person is unavailable.", FailureKind.NotFound);

    public async Task SaveAsync(string parish, string person, SavePersonPhotoDto request, CancellationToken ct)
    {
        await proof.RequireMfaAsync(ct);
        var root = await access.RequireAsync(parish, Permissions.PeopleWrite, ct);
        await PersonAsync(parish, person, ct);
        var image = request.Image?.Trim() ?? string.Empty;
        byte[] bytes;
        try { bytes = image.StartsWith(Prefix, StringComparison.Ordinal) ? Convert.FromBase64String(image[Prefix.Length..]) : []; }
        catch (FormatException) { bytes = []; }
        if (bytes is not [0xFF, 0xD8, 0xFF, ..] || bytes.Length > MaximumBytes)
            throw new DomainException("invalid_file", "Choose a JPG, PNG or WebP photo; it is sent as a small square JPEG.");
        var op = actor.CreateOperation(request.OperationId, new { person, size = bytes.Length, digest = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes)) },
            clock, "person-photo:v1:" + person);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is not null)
            return;
        var existing = await records.ReadAsync<PersonPhoto>(RecordScopes.Parish(parish), Key(person), ct);
        var photo = new PersonPhoto { PersonId = person, Image = image, SetBy = actor.AccountId, SetAt = op.At };
        await records.CommitAsync(RecordScopes.Parish(parish), op, "person.photo_set", person,
            [RecordChange.Replace("parish", "parish", root.Value, root.Version),
             existing is null ? RecordChange.Create(Key(person), "personPhoto", photo) : RecordChange.Replace(Key(person), "personPhoto", photo, existing.Version)],
            new CommandResult { Id = person, Status = "Set" }, ct);
    }

    public async Task RemoveAsync(string parish, string person, RemovePersonPhotoDto request, CancellationToken ct)
    {
        await proof.RequireMfaAsync(ct);
        var root = await access.RequireAsync(parish, Permissions.PeopleWrite, ct);
        await PersonAsync(parish, person, ct);
        var op = actor.CreateOperation(request.OperationId, new { person, remove = true }, clock, "person-photo:v1:" + person);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is not null)
            return;
        if (await records.ReadAsync<PersonPhoto>(RecordScopes.Parish(parish), Key(person), ct) is not { } existing)
            return; // already without a photo
        await records.CommitAsync(RecordScopes.Parish(parish), op, "person.photo_removed", person,
            [RecordChange.Replace("parish", "parish", root.Value, root.Version), RecordChange.Remove(Key(person), existing.Version)],
            new CommandResult { Id = person, Status = "Removed" }, ct);
    }

    public async Task<IReadOnlyDictionary<string, string>> ReadAsync(string parish, IReadOnlyCollection<string> people, CancellationToken ct)
    {
        await access.RequireAsync(parish, Permissions.PeopleRead, ct);
        if (people.Count > 100)
            throw new DomainException("invalid_input", "Ask for at most 100 photos at once.");
        var found = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var person in people.Distinct(StringComparer.Ordinal))
            if (await records.ReadAsync<PersonPhoto>(RecordScopes.Parish(parish), Key(person), ct) is { } row && row.Value.PersonId == person)
                found[person] = row.Value.Image;
        return found;
    }

    private async Task PersonAsync(string parish, string person, CancellationToken ct)
    {
        if ((await records.ReadAsync<Person>(RecordScopes.Parish(parish), "person:" + person, ct))?.Value is not { } value || value.ParishId != parish)
            throw Missing();
    }
}
