// Purpose: what the signed-in account does for one archdiocese without holding an appointment there, so the portal can show it the page.
// Main members: ArchdioceseId, Name, CalendarDelegate (prepares liturgical calendar drafts) and BillingRepresentative (named by the bishop).

namespace ParishLife.Api.DTOs.Organizations;

public class ArchdioceseDutyDto
{
    public string ArchdioceseId { get; set; } = string.Empty;

    public string Name { get; set; } = string.Empty;

    public bool CalendarDelegate { get; set; }

    public bool BillingRepresentative { get; set; }
}
