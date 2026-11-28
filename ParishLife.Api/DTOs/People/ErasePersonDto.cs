// Purpose: permanently deletes a person record created by mistake: the record's version and the person's name typed again.
// Main members: OperationId, Version and ConfirmName.

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.People;

public class ErasePersonDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [Required, StringLength(1024)]
    public string Version { get; set; } = string.Empty;

    [Required, StringLength(300)]
    public string ConfirmName { get; set; } = string.Empty;
}
