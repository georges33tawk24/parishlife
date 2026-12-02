// Purpose: creates a music folder or album, or renames one (Version is then the folder's current version). The kind is chosen when the
// folder is created and kept afterwards.
// Main members: OperationId, Version, Name and Kind.

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Scheduling;

public class SaveMusicFolderDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [StringLength(1024)]
    public string? Version { get; set; } = null;

    [Required]
    [StringLength(100, MinimumLength = 1)]
    public string Name { get; set; } = string.Empty;

    [RegularExpression("^(Folder|Album)$")]
    public string Kind { get; set; } = "Folder";
}
