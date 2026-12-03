// Purpose: represents publish plan input/output data.
// Main members: OperationId, Name, Amount, Currency, MinorUnits (optional: derived from a known currency, owner 2 December 2026),
// TermMonths, Modules.

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Billing;

public class PublishPlanDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [Required]
    [StringLength(500)]
    public string Name { get; set; } = string.Empty;

    public decimal Amount { get; set; }

    [Required]
    [StringLength(500)]
    public string Currency { get; set; } = string.Empty;

    // Leave empty for a known currency (USD 2, LBP 0, …: CurrencyMinorUnits); state it only for another currency.
    [Range(0, 4)]
    public int? MinorUnits { get; set; } = null;

    public int TermMonths { get; set; }
    [Required]
    public string[] Modules { get; set; } = Array.Empty<string>();
}
