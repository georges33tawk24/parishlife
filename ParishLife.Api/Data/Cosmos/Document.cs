// Purpose: the versioned envelope every stored document has: id, partition key, type, the data and its schema version (with the
// store's ETag when read).
// Main members: Id, PartitionKey, Type, Data, SchemaVersion, ETag.

using System.Text.Json.Serialization;

namespace ParishLife.Api.Data.Cosmos;

public sealed record Document<T>(string Id, string PartitionKey, string Type, T Data, int SchemaVersion = 1)
{
    [JsonPropertyName("_etag")]
    public string? ETag { get; init; }
}
