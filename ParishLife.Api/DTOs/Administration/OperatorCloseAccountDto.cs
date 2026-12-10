// Purpose: a super admin's request to close another person's verified account for good, with the super admin's own fresh proof.
// Main members: OperationId (idempotency), Version (the account's current version), Reason (optional; a blank one is recorded as a default),
// Confirmation (must be "CLOSE"), CurrentPassword and CurrentCode. Proofs never enter the operation fingerprint, receipt or audit.

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Administration;

public class OperatorCloseAccountDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [Required, StringLength(1024)]
    public string Version { get; set; } = string.Empty;

    [StringLength(1000)]
    public string? Reason { get; set; } = null;

    [Required, StringLength(10)]
    public string Confirmation { get; set; } = string.Empty;

    [StringLength(200)]
    public string? CurrentPassword { get; set; } = null;

    [StringLength(12)]
    public string? CurrentCode { get; set; } = null;
}
