// Purpose: requests a bishop-authorized staff invitation with explicitly scoped duties and private fresh proofs.
// Main members: OperationId, ScopeVersion, AccountId (an existing account) or InviteeName with InviteeEmail (a person not on ParishLife
// yet, invited by a private link; owner, 8 December 2026), Role, Allows, Denies, Restrictions, StartsAt/EndsAt, optional AcceptBy/ReviewDueAt,
// the evidence choice (EvidenceKind with EvidenceFileId, or a typed EvidenceReference) and the fresh proofs.

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Organizations;

public class InviteStaffAppointmentDto
{

    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [Required]
    [StringLength(1024)]
    public string ScopeVersion { get; set; } = string.Empty;

    // An existing account, or null when the person is invited by email (InviteeName and InviteeEmail).
    public Guid? AccountId { get; set; } = null;

    [StringLength(120)]
    public string? InviteeName { get; set; } = null;

    [EmailAddress]
    [StringLength(254)]
    public string? InviteeEmail { get; set; } = null;

    [Required]
    [EnumDataType(typeof(StaffAppointmentRole))]
    public StaffAppointmentRole? Role { get; set; }

    [Required]
    [MaxLength(64)]
    public string[] Allows { get; set; } = Array.Empty<string>();

    [Required]
    [MaxLength(64)]
    public string[] Denies { get; set; } = Array.Empty<string>();

    // One optional note of what the appointee may not do (owner, 2 December 2026), in place of a list of denied duties.
    [StringLength(1000)]
    public string? Restrictions { get; set; } = null;

    public DateTimeOffset StartsAt { get; set; }

    public DateTimeOffset? EndsAt { get; set; }

    // Optional (owner, 2 December 2026: no "accept by" or "review due" on the form): the nominee then has 14 days to answer
    // (less when the appointment ends sooner), and without a review date the appointment is reviewed at its end.
    public DateTimeOffset? AcceptBy { get; set; }

    public DateTimeOffset? ReviewDueAt { get; set; }

    public bool IsHead { get; set; }

    [Required]
    [StringLength(2000)]
    public string Reason { get; set; } = string.Empty;

    // Older clients type a reference; the form chooses Verbal, Document or Both and attaches the document (EvidenceFileId).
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
