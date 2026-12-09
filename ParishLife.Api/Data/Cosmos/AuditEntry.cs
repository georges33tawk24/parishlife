// Purpose: the audit entry written in the same transaction as the change it records.
// Main members: ActorId, Action, ResourceId, OperationId, At, Reason, ActingAppointmentId.

namespace ParishLife.Api.Data.Cosmos;

internal sealed record AuditEntry(string ActorId, string Action, string ResourceId, string OperationId, DateTimeOffset At, string? Reason = null, string? ActingAppointmentId = null);
