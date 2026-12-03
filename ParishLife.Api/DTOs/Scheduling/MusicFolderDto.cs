// Purpose: a music folder or album as the library lists it, with how many active songs it holds.
// Main members: Id, Name, Kind, Version, SongCount and CreatedAt.

namespace ParishLife.Api.DTOs.Scheduling;

public class MusicFolderDto
{
    public string Id { get; set; } = string.Empty;

    public string Name { get; set; } = string.Empty;

    public string Kind { get; set; } = "Folder";

    public string Version { get; set; } = string.Empty;

    public int SongCount { get; set; }

    public DateTimeOffset CreatedAt { get; set; }
}
