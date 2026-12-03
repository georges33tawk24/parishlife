// Purpose: a folder or an album the parish uses to organise its music library (owner, 2 December 2026). Songs are put in one or several
// by work (MusicPlacement), so a revised version stays where its work was.
// Main members: Id, ParishId, Name, Kind (Folder or Album), CreatedBy, CreatedAt and UpdatedAt.

namespace ParishLife.Api.Models;

public class MusicFolder
{
    public string Id { get; set; } = string.Empty;

    public string ParishId { get; set; } = string.Empty;

    public string Name { get; set; } = string.Empty;

    // Folder or Album.
    public string Kind { get; set; } = "Folder";

    public string CreatedBy { get; set; } = string.Empty;

    public DateTimeOffset CreatedAt { get; set; }

    public DateTimeOffset UpdatedAt { get; set; }
}
