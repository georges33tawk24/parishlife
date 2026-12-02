// Purpose: represents a super admin's deletion of a church or archdiocese registration that was never verified (owner, 29 November 2026).
// Main members: OperationId, Version, Reason (kept in the audit row).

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

    [Required]
    [StringLength(500)]
    public string Reason { get; set; } = string.Empty;
}
