// Purpose: sets a person's profile photo: the portal's square JPEG as a data URL (at most about 90 KB).
// Main members: OperationId and Image.

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.People;

public class SavePersonPhotoDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [Required]
    [StringLength(120000)]
    public string Image { get; set; } = string.Empty;
}
