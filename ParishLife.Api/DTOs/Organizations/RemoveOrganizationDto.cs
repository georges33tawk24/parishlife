// Purpose: represents a super admin's deletion of a church or archdiocese registration that was never verified (owner, 29 November 2026),
// or of an archdiocese nothing depends on any more.
// Main members: OperationId, Version, Reason (optional since 2 December 2026; a blank one is kept in the audit row as a default reason).

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Organizations;

public class RemoveOrganizationDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [Required]
    [StringLength(1024)]
    public string Version { get; set; } = string.Empty;

    [StringLength(500)]
    public string? Reason { get; set; } = null;
}
