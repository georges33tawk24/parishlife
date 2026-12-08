// Purpose: a signed-in person claims a staff appointment invitation sent to their email before they had an account (owner,
// 8 December 2026). The token is a credential: it is checked against its stored hash and never enters the operation fingerprint.
// Main members: OperationId, ArchdioceseId, ParishId (a priest appointment's church, else null), AppointmentId, Token.

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Organizations;

public class ClaimStaffAppointmentDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [NotEmptyGuid]
    public Guid ArchdioceseId { get; set; }

    public Guid? ParishId { get; set; } = null;

    [NotEmptyGuid]
    public Guid AppointmentId { get; set; }

    [Required]
    [StringLength(100, MinimumLength = 20)]
    public string Token { get; set; } = string.Empty;
}
