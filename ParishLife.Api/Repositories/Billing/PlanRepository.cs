// Purpose: reads and publishes versioned plan terms in the Catalog container's "plans" partition, in both storage modes, keeping an
// operation receipt and an audit entry for each publication.
// Main functions: GetAsync, ListAsync (at most 100 plans, by name), PublishAsync (an exact retry replays its receipt; another input or
// actor under the same operation is refused). Plans published before 9 December 2026 by the former EF Core repository are stored under
// their bare id with the fingerprint and publisher beside the terms and no receipt: they are listed and read the same way, and a retry of
// that publication still replays (LegacyReplayAsync).

using System.Text.Json;
using ParishLife.Api.Configuration;
using ParishLife.Api.Data.Cosmos;
using ParishLife.Api.Interfaces.Repositories.Billing;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using static ParishLife.Api.Data.Cosmos.JsonDefaults;

namespace ParishLife.Api.Repositories.Billing;

internal sealed class PlanRepository(IDocumentDatabase database) : IPlanRepository
{
    private const string Key = "plans";
    private readonly PartitionDocuments documents = new(database);

    public async Task<PlanDefinition?> GetAsync(string id, CancellationToken ct)
        => (await documents.ReadAsync<PlanDefinition>(Containers.Catalog, Key, "plan:" + id, ct))?.Value
            ?? (await LegacyAsync(id, ct))?.Plan;

    public async Task<IReadOnlyList<PlanDefinition>> ListAsync(CancellationToken ct)
    {
        var plans = await documents.QueryAsync<PlanDefinition>(Containers.Catalog, Key, StorageQuery.Type("plan"), ct, 101);
        if (plans.Count > 100)
            throw new DomainException("catalog_limit", "Plan catalogue requires versioned retirement before further publication.", FailureKind.Conflict);
        return plans.OrderBy(p => p.Name, StringComparer.Ordinal).ToArray();
    }

    public async Task<PlanDefinition> PublishAsync(PlanDefinition plan, Operation operation, CancellationToken ct)
    {
        if (await documents.ReplayAsync<PlanDefinition>(Containers.Catalog, Key, operation, ct) is { } prior)
            return prior;
        if (await LegacyAsync(plan.Id, ct) is { } legacy)
            return legacy.Fingerprint == operation.Fingerprint && legacy.PublishedBy == operation.ActorId
                ? legacy.Plan
                : throw new DomainException("operation_reused", "This plan ID already belongs to another publication operation.", FailureKind.Conflict);
        try
        {
            await documents.CommitAsync(documents.Batch(Containers.Catalog, Key).CreateItem(Row("plan:" + plan.Id, Key, "plan", plan))
                .CreateItem(Receipt(Key, operation, plan)).CreateItem(Audit(Key, operation, "billing.plan_publish", plan.Id)), ct);
            return plan;
        }
        catch (DomainException ex) when (ex.Code == "write_conflict")
        {
            if (await documents.ReplayAsync<PlanDefinition>(Containers.Catalog, Key, operation, ct) is { } replay)
                return replay;
            throw;
        }
    }

    // A plan the EF Core repository wrote: { id, partitionKey: "plans", type: "plan", schemaVersion: 1, fingerprint, publishedBy, data }.
    private async Task<(PlanDefinition Plan, string? Fingerprint, string? PublishedBy)?> LegacyAsync(string id, CancellationToken ct)
    {
        var row = await database.ReadAsync(Containers.Catalog, Key, id, ct);
        if (row is null)
            return null;
        var document = row.Document;
        if (!document.TryGetProperty("type", out var type) || type.GetString() != "plan")
            return null;
        if (!document.TryGetProperty("schemaVersion", out var version) || version.GetInt32() != 1)
            throw new DomainException("unsupported_document_version", "A plan data upgrade is required.", FailureKind.Unavailable);
        var plan = document.GetProperty("data").Deserialize<PlanDefinition>(Options)
            ?? throw new DomainException("unsupported_document_version", "A plan data upgrade is required.", FailureKind.Unavailable);
        return (plan, Text(document, "fingerprint"), Text(document, "publishedBy"));
    }

    private static string? Text(JsonElement document, string name) => document.TryGetProperty(name, out var value) ? value.GetString() : null;
}
