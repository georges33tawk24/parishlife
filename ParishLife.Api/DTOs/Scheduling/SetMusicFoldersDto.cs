// Purpose: puts a song (the work of the given music version) in the listed folders and albums, replacing where it was; an empty list
// takes it out of every folder.
// Main members: OperationId and FolderIds (at most 20).

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Scheduling;

public class SetMusicFoldersDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [Required]
    [MaxLength(20)]
    public Guid[] FolderIds { get; set; } = Array.Empty<Guid>();
}
