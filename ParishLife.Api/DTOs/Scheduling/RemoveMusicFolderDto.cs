// Purpose: deletes a music folder or album at its current version. The songs stay in the library; only the folder goes.
// Main members: OperationId and Version.

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Scheduling;

public class RemoveMusicFolderDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [Required]
    [StringLength(1024)]
    public string Version { get; set; } = string.Empty;
}
