// Purpose: returns an authorized appointment summary without exposing private credential or evidence payloads.
// Main members: Id, ArchdioceseId, ParishId, AccountId, AccountName, ScopeName, Role, Allows, Restrictions, evidence (appointers only)
// and related workflow state.

using ParishLife.Api.Models.Enums;

namespace ParishLife.Api.DTOs.Organizations;

public class StaffAppointmentDto
{

    public string Id { get; set; } = string.Empty;

    public string ArchdioceseId { get; set; } = string.Empty;

    public string? ParishId { get; set; }

    public string AccountId { get; set; } = string.Empty;

    // The appointee's display name (else username), shown to those who appoint so nobody reads account references.
    public string? AccountName { get; set; } = null;

    public string ScopeName { get; set; } = string.Empty;

    public string? Restrictions { get; set; } = null;

    // Shown to those who appoint only, like EvidenceReference.
    public AppointmentEvidenceKind? EvidenceKind { get; set; } = null;

    public string? EvidenceFileId { get; set; } = null;

    public StaffAppointmentRole Role { get; set; }

    public string[] Allows { get; set; } = Array.Empty<string>();

    public string[] Denies { get; set; } = Array.Empty<string>();

    public string Status { get; set; } = string.Empty;

    public bool Effective { get; set; }

    public bool Head { get; set; }

    public DateTimeOffset StartsAt { get; set; }

    public DateTimeOffset? EndsAt { get; set; }

    public DateTimeOffset AcceptBy { get; set; }

    public DateTimeOffset? ReviewDueAt { get; set; }

    public bool ReviewOverdue { get; set; }

    public string InvitedBy { get; set; } = string.Empty;

    public DateTimeOffset InvitedAt { get; set; }

    public DateTimeOffset? RespondedAt { get; set; }

    public DateTimeOffset? LastReviewedAt { get; set; }

    public DateTimeOffset? HeadStartsAt { get; set; }

    public DateTimeOffset? HeadEndsAt { get; set; }

    public string Reason { get; set; } = string.Empty;

    public string? LastActionReason { get; set; }

    public string? EvidenceReference { get; set; }

    // Invited by email and not yet claimed: the address, masked (owner, 8 December 2026).
    public string? PendingEmail { get; set; } = null;

    // Only in the answer that created an email invitation: the private link token, shown once to the inviter.
    public string? ClaimToken { get; set; } = null;

    // Only in that answer: whether the invitation email was accepted for delivery (not proof of receipt).
    public bool InviteEmailSent { get; set; }
}
