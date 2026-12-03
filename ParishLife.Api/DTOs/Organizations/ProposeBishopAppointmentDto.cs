// Purpose: carries operator-reviewed factual input for a first bishop invitation without accepting self-selected authority.
// Main members: OperationId, OrganizationVersion, AccountId, effective dates, optional acceptance/review dates (defaults: 14 days to answer,
// review at the end), the evidence choice (EvidenceKind with EvidenceFileId, or a typed EvidenceReference), and reason.

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Organizations;

public class ProposeBishopAppointmentDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [Required]
    [StringLength(1024)]
    public string OrganizationVersion { get; set; } = string.Empty;

    [NotEmptyGuid]
    public Guid AccountId { get; set; }

    public DateTimeOffset StartsAt { get; set; }

    public DateTimeOffset? EndsAt { get; set; }

    public DateTimeOffset? AcceptBy { get; set; }

    public DateTimeOffset? ReviewDueAt { get; set; }

    [StringLength(500)]
    public string? EvidenceReference { get; set; } = null;

    [EnumDataType(typeof(AppointmentEvidenceKind))]
    public AppointmentEvidenceKind? EvidenceKind { get; set; } = null;

    public Guid? EvidenceFileId { get; set; } = null;

    [Required]
    [StringLength(2000)]
    public string Reason { get; set; } = string.Empty;
}
