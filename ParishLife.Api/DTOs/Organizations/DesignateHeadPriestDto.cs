// Purpose: sets one explicit head period on an already accepted priest appointment.
// Main members: OperationId, Version, StartsAt, EndsAt, Reason, the evidence choice (EvidenceKind, EvidenceFileId or EvidenceReference),
// CurrentPassword and related workflow state.

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Organizations;

public class DesignateHeadPriestDto
{

    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [Required]
    [StringLength(1024)]
    public string Version { get; set; } = string.Empty;

    public DateTimeOffset StartsAt { get; set; }

    public DateTimeOffset? EndsAt { get; set; }

    [Required]
    [StringLength(2000)]
    public string Reason { get; set; } = string.Empty;

    // Verbal, Document or Both with the attached file; a typed reference is still accepted from older clients.
    [StringLength(500)]
    public string? EvidenceReference { get; set; } = null;

    [EnumDataType(typeof(AppointmentEvidenceKind))]
    public AppointmentEvidenceKind? EvidenceKind { get; set; } = null;

    public Guid? EvidenceFileId { get; set; } = null;

    [Required]
    [StringLength(200)]
    public string CurrentPassword { get; set; } = string.Empty;

    [Required]
    [StringLength(12)]
    public string CurrentCode { get; set; } = string.Empty;
}
