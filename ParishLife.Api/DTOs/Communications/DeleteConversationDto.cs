// Purpose: a super admin deletes one inbox conversation (owner, 15 December 2026): it is hidden from everyone and kept in storage.
// Main members: OperationId (the idempotency key). It carries no message text, so nothing of the chat reaches the fingerprint or audit.

using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Communications;

public class DeleteConversationDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }
}
