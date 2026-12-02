// Purpose: represents a super admin's correction of a church's or an archdiocese's details (owner, 29 November 2026).
// Main members: OperationId, Version, Name, Locality, Contact (churches only; an archdiocese has none).

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Organizations;

public class UpdateOrganizationDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [Required]
    [StringLength(1024)]
    public string Version { get; set; } = string.Empty;

    [Required]
    [StringLength(200)]
    public string Name { get; set; } = string.Empty;

    [Required]
    [StringLength(200)]
    public string Locality { get; set; } = string.Empty;

    [StringLength(320)]
    public string? Contact { get; set; } = null;
}
