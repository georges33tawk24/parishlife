// Purpose: one account a bishop or super admin may appoint, found by name, username or email; it carries no credential
// or status history. The email is masked; so is a username that is an email, except for a super admin.
// Main members: AccountId, UserName, DisplayName and MaskedEmail.

namespace ParishLife.Api.DTOs.Organizations;

public class AppointmentCandidateDto
{
    public string AccountId { get; set; } = string.Empty;

    public string UserName { get; set; } = string.Empty;

    public string DisplayName { get; set; } = string.Empty;

    public string? MaskedEmail { get; set; } = null;
}
