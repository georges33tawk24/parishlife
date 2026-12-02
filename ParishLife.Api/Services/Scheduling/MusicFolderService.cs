// Purpose: folders and albums that organise the parish music library (owner, 2 December 2026), with the music library's own permissions:
// schedule.read lists them, music.manage creates, renames and deletes them and puts songs in them (both with the authenticator and the
// core module). A song is placed by work, so its revisions stay in place; deleting a folder leaves the songs in the library.
// Main functions: ListAsync, CreateAsync, RenameAsync, RemoveAsync, SetForMusicAsync, and FoldersByWorkAsync (the live folders of every
// work, which the library search uses to show and filter by folder).

using ParishLife.Api.DTOs.Scheduling;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Interfaces.Services.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Accounts;

namespace ParishLife.Api.Services.Scheduling;

public class MusicFolderService(IRecordTransactions records, IParishAccess access, ICurrentActor actor, MfaAccountAccess proof, TimeProvider clock)
{
    internal const int MaxFolders = 200;
    private static string Key(string id) => "musicFolder:" + id;
    private static string PlacementKey(string workId) => "musicPlacement:" + workId;
    private static DomainException Missing() => new("resource_not_found", "The requested folder is unavailable.", FailureKind.NotFound);

    private async Task<Versioned<Parish>> AuthorizeAsync(string parish, string permission, CancellationToken ct)
    {
        await proof.RequireMfaAsync(ct);
        var root = await access.RequireAsync(parish, permission, ct);
        await access.RequireModuleAsync(parish, "core", ct);
        return root;
    }

    public async Task<IReadOnlyList<MusicFolderDto>> ListAsync(string parish, CancellationToken ct)
    {
        await AuthorizeAsync(parish, Permissions.ScheduleRead, ct);
        var folders = await records.CollectAsync<MusicFolder>(RecordScopes.Parish(parish), "musicFolder", ct, MaxFolders);
        var active = (await records.CollectAsync<MusicVersion>(RecordScopes.Parish(parish), "music", ct, 2000))
            .Where(r => r.Value.Status == "Active").Select(r => r.Value.WorkId).ToHashSet(StringComparer.Ordinal);
        var byWork = await FoldersByWorkAsync(records, parish, ct);
        return folders.Where(r => r.Value.ParishId == parish)
            .OrderBy(r => r.Value.Kind, StringComparer.Ordinal).ThenBy(r => r.Value.Name, StringComparer.CurrentCultureIgnoreCase)
            .Select(r => new MusicFolderDto
            {
                Id = r.Value.Id, Name = r.Value.Name, Kind = r.Value.Kind, Version = r.Version, CreatedAt = r.Value.CreatedAt,
                SongCount = byWork.Count(w => active.Contains(w.Key) && w.Value.Contains(r.Value.Id, StringComparer.Ordinal))
            }).ToArray();
    }

    public async Task<MusicFolderDto> CreateAsync(string parish, SaveMusicFolderDto request, CancellationToken ct)
    {
        var root = await AuthorizeAsync(parish, Permissions.MusicManage, ct);
        var op = actor.CreateOperation(request.OperationId, request, clock, "music-folder:v1:" + parish);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is { } prior)
            return await ProjectAsync(parish, prior.Id, ct);
        var folders = await records.CollectAsync<MusicFolder>(RecordScopes.Parish(parish), "musicFolder", ct, MaxFolders);
        if (folders.Count >= MaxFolders)
            throw new DomainException("invalid_input", $"A library keeps at most {MaxFolders} folders and albums.");
        var name = Name(request.Name);
        Unique(folders, name, null);
        var item = new MusicFolder
        {
            Id = op.Id, ParishId = parish, Name = name, Kind = request.Kind == "Album" ? "Album" : "Folder", CreatedBy = actor.AccountId,
            CreatedAt = op.At, UpdatedAt = op.At
        };
        await records.CommitAsync(RecordScopes.Parish(parish), op, "music.folder_create", item.Id,
            [RecordChange.Replace("parish", "parish", root.Value, root.Version), RecordChange.Create(Key(item.Id), "musicFolder", item)],
            new CommandResult { Id = item.Id, Status = item.Kind }, ct);
        return await ProjectAsync(parish, item.Id, ct);
    }

    public async Task<MusicFolderDto> RenameAsync(string parish, string id, SaveMusicFolderDto request, CancellationToken ct)
    {
        var root = await AuthorizeAsync(parish, Permissions.MusicManage, ct);
        var op = actor.CreateOperation(request.OperationId, request, clock, "music-folder-rename:v1:" + id);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is not null)
            return await ProjectAsync(parish, id, ct);
        var row = await ReadAsync(parish, id, ct);
        var name = Name(request.Name);
        Unique(await records.CollectAsync<MusicFolder>(RecordScopes.Parish(parish), "musicFolder", ct, MaxFolders), name, id);
        row.Value.Name = name;
        row.Value.UpdatedAt = op.At;
        await records.CommitAsync(RecordScopes.Parish(parish), op, "music.folder_rename", id,
            [RecordChange.Replace("parish", "parish", root.Value, root.Version), RecordChange.Replace(Key(id), "musicFolder", row.Value, Versions.Require(request.Version))],
            new CommandResult { Id = id, Status = row.Value.Kind }, ct);
        return await ProjectAsync(parish, id, ct);
    }

    public async Task RemoveAsync(string parish, string id, RemoveMusicFolderDto request, CancellationToken ct)
    {
        var root = await AuthorizeAsync(parish, Permissions.MusicManage, ct);
        var op = actor.CreateOperation(request.OperationId, request, clock, "music-folder-remove:v1:" + id);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is not null)
            return;
        await ReadAsync(parish, id, ct);
        // The songs' placements keep the id; it is ignored once the folder is gone (FoldersByWorkAsync), so nothing else is rewritten.
        await records.CommitAsync(RecordScopes.Parish(parish), op, "music.folder_remove", id,
            [RecordChange.Replace("parish", "parish", root.Value, root.Version), RecordChange.Remove(Key(id), Versions.Require(request.Version))],
            new CommandResult { Id = id, Status = "Removed" }, ct);
    }

    // Puts the song of this music version in the given folders (replacing where it was) and returns its live folder ids.
    public async Task<string[]> SetForMusicAsync(string parish, string musicId, SetMusicFoldersDto request, CancellationToken ct)
    {
        var root = await AuthorizeAsync(parish, Permissions.MusicManage, ct);
        var music = await records.ReadAsync<MusicVersion>(RecordScopes.Parish(parish), "music:" + musicId, ct);
        if (music is null || music.Value.ParishId != parish || music.Value.Id != musicId)
            throw new DomainException("resource_not_found", "The requested music is unavailable.", FailureKind.NotFound);
        var workId = music.Value.WorkId;
        var op = actor.CreateOperation(request.OperationId, request, clock, "music-placement:v1:" + workId);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is null)
        {
            var wanted = request.FolderIds.Select(Guard.Id).Distinct(StringComparer.Ordinal).ToArray();
            foreach (var folder in wanted)
                await ReadAsync(parish, folder, ct);
            var placement = new MusicPlacement { WorkId = workId, ParishId = parish, FolderIds = wanted, UpdatedBy = actor.AccountId, UpdatedAt = op.At };
            var previous = await records.ReadAsync<MusicPlacement>(RecordScopes.Parish(parish), PlacementKey(workId), ct);
            await records.CommitAsync(RecordScopes.Parish(parish), op, "music.placement_set", workId,
                [RecordChange.Replace("parish", "parish", root.Value, root.Version),
                 previous is null ? RecordChange.Create(PlacementKey(workId), "musicPlacement", placement)
                     : RecordChange.Replace(PlacementKey(workId), "musicPlacement", placement, previous.Version)],
                new CommandResult { Id = workId, Status = wanted.Length.ToString(System.Globalization.CultureInfo.InvariantCulture) }, ct);
        }
        return (await FoldersByWorkAsync(records, parish, ct)).GetValueOrDefault(workId, []);
    }

    // Every work's folders, with ids of deleted folders left out. Bounded like the library itself (in memory, 2000 works).
    internal static async Task<Dictionary<string, string[]>> FoldersByWorkAsync(IRecordTransactions records, string parish, CancellationToken ct)
    {
        var live = (await records.CollectAsync<MusicFolder>(RecordScopes.Parish(parish), "musicFolder", ct, MaxFolders))
            .Where(r => r.Value.ParishId == parish).Select(r => r.Value.Id).ToHashSet(StringComparer.Ordinal);
        return (await records.CollectAsync<MusicPlacement>(RecordScopes.Parish(parish), "musicPlacement", ct, 2000))
            .Where(r => r.Value.ParishId == parish)
            .ToDictionary(r => r.Value.WorkId, r => r.Value.FolderIds.Where(live.Contains).ToArray(), StringComparer.Ordinal);
    }

    private static string Name(string value) => Guard.Text(value, "Folder name", 100);

    private static void Unique(IReadOnlyList<Versioned<MusicFolder>> folders, string name, string? except)
    {
        if (folders.Any(f => f.Value.Id != except && string.Equals(f.Value.Name, name, StringComparison.CurrentCultureIgnoreCase)))
            throw new DomainException("invalid_input", "A folder or album with this name already exists.");
    }

    private async Task<Versioned<MusicFolder>> ReadAsync(string parish, string id, CancellationToken ct)
    {
        var row = await records.ReadAsync<MusicFolder>(RecordScopes.Parish(parish), Key(id), ct) ?? throw Missing();
        if (row.Value.Id != id || row.Value.ParishId != parish)
            throw Missing();
        return row;
    }

    private async Task<MusicFolderDto> ProjectAsync(string parish, string id, CancellationToken ct)
        => (await ListAsync(parish, ct)).FirstOrDefault(f => f.Id == id) ?? throw Missing();
}
