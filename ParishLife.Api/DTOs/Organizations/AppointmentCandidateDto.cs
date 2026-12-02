// Purpose: one account a bishop or super admin may appoint, found by name, username or email; it carries no credential,
// status history or full email address (the email is masked).
// Main members: AccountId, UserName, DisplayName and MaskedEmail.

namespace ParishLife.Api.DTOs.Organizations;

public class AppointmentCandidateDto
{
    public string AccountId { get; set; } = string.Empty;

    public string UserName { get; set; } = string.Empty;

    public string DisplayName { get; set; } = string.Empty;

    public string? MaskedEmail { get; set; } = null;
}
