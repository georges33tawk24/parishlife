// Purpose: the idempotency receipt kept beside a committed operation, so an exact retry replays its result.
// Main members: ActorId, Fingerprint, Result, At.

using System.Text.Json;

namespace ParishLife.Api.Data.Cosmos;

internal sealed record OperationReceipt(string ActorId, string Fingerprint, JsonElement Result, DateTimeOffset At);
