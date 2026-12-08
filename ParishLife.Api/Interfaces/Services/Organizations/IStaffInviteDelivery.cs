// Purpose: sends a staff appointment invitation link to a person not on ParishLife yet (owner, 8 December 2026).
// Main members: SendAsync (true only when the email provider accepted the message; acceptance is not proof of receipt).

namespace ParishLife.Api.Interfaces.Services.Organizations;

public interface IStaffInviteDelivery
{
    Task<bool> SendAsync(string email, string name, string roleAndPlace, string link, DateTimeOffset expiresAt, CancellationToken ct);
}
