// Purpose: the decimal places of the currencies a plan may be priced in (ISO 4217), so publishing a plan does not ask for them
// (owner, 2 December 2026: USD has 2, LBP 0). A currency outside the list still needs its decimal places stated explicitly.
// Main member: For returns the decimal places of a known currency code, or null.

namespace ParishLife.Api.Models;

public static class CurrencyMinorUnits
{
    private static readonly IReadOnlyDictionary<string, int> Known = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase)
    {
        ["USD"] = 2, ["EUR"] = 2, ["GBP"] = 2, ["CAD"] = 2, ["AUD"] = 2, ["CHF"] = 2, ["AED"] = 2, ["SAR"] = 2,
        ["EGP"] = 2, ["SYP"] = 2, ["JOD"] = 3, ["KWD"] = 3, ["IQD"] = 3, ["LBP"] = 0, ["JPY"] = 0
    };

    public static int? For(string? currency)
        => currency is not null && Known.TryGetValue(currency.Trim(), out var units) ? units : null;
}
