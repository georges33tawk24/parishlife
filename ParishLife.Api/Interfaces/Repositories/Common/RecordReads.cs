// Purpose: the bounded "read every row of a type" helper over IRecordTransactions, kept beside RecordScopes.
// Main function: CollectAsync (pages through one scope and type, refusing more rows than the stated maximum).

using ParishLife.Api.Models;

namespace ParishLife.Api.Interfaces.Repositories.Common;

public static class RecordReads
{
    public static async Task<IReadOnlyList<Versioned<T>>> CollectAsync<T>(this IRecordTransactions records, RecordScope scope, string type, CancellationToken ct, int maximum = 5000, params RecordCondition[] conditions)
    {
        var result = new List<Versioned<T>>();
        string? cursor = null;
        do
        {
            var page = await records.PageAsync<T>(scope, type, 100, cursor, ct, conditions);
            result.AddRange(page.Items);
            cursor = page.ContinuationToken;
            if (result.Count > maximum)
                throw new ParishLife.Api.Models.DomainException("operation_too_large", "Use a bounded background job for this dataset.");
        }
        while (cursor is not null);
        return result;
    }
}
