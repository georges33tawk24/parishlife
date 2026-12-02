// Purpose: removes a person's profile photo (the initials show again).
// Main members: OperationId.

using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.People;

public class RemovePersonPhotoDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }
}
