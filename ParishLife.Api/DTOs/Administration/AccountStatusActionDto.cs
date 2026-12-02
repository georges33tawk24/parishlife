// Purpose: a platform operator's request to suspend, reinstate or delete one account, or to make it a super admin or take that away;
// it carries no credential.
// Main members: OperationId (idempotency), Version (the account's current version) and Reason (optional since 2 December 2026; a blank
// one is recorded in the history and audit as a default reason).

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Administration;

public class AccountStatusActionDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [Required, StringLength(1024)]
    public string Version { get; set; } = string.Empty;

    [StringLength(1000)]
    public string? Reason { get; set; } = null;
}
