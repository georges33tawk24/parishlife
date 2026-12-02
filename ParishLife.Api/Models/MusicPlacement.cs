// Purpose: the folders and albums one music work is in. Kept by work, not by version, so every version of a song shares its place; an
// id of a folder deleted since is ignored when read.
// Main members: WorkId, ParishId, FolderIds, UpdatedBy and UpdatedAt.

namespace ParishLife.Api.Models;

public class MusicPlacement
{
    public string WorkId { get; set; } = string.Empty;

    public string ParishId { get; set; } = string.Empty;

    public string[] FolderIds { get; set; } = Array.Empty<string>();

    public string UpdatedBy { get; set; } = string.Empty;

    public DateTimeOffset UpdatedAt { get; set; }
}
