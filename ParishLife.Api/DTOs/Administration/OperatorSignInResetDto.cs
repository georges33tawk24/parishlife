// Purpose: a super admin's request to give a locked-out person a way back in (owner, 21 December 2026: "the super admin can change
// the password of any user … they dont have their gmail"): a new password the super admin types, optionally a new sign-in email
// and the removal of the person's authenticator, with the super admin's own fresh proof.
// Main members: OperationId (idempotency), Version (the account's current version), Reason (optional; a default is recorded),
// NewPassword, NewEmail (optional), RemoveAuthenticator, CurrentPassword and CurrentCode (the super admin's proof).
// The new password, the new email and the proofs never enter the operation fingerprint, receipt or audit.

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Administration;

public class OperatorSignInResetDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [Required, StringLength(1024)]
    public string Version { get; set; } = string.Empty;

    [StringLength(1000)]
    public string? Reason { get; set; } = null;

    [Required, StringLength(200, MinimumLength = 8)]
    public string NewPassword { get; set; } = string.Empty;

    [EmailAddress, StringLength(254)]
    public string? NewEmail { get; set; } = null;

    public bool RemoveAuthenticator { get; set; } = false;

    [StringLength(200)]
    public string? CurrentPassword { get; set; } = null;

    [StringLength(12)]
    public string? CurrentCode { get; set; } = null;
}
