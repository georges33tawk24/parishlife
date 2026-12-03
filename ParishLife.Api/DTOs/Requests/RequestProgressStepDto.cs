// Purpose: one applicant-visible step of a request as its progress bar shows it: what happened, when, and who did it (only the actor's
// display name and role; never an account id, contact or internal note).
// Main members: Action, At, ActorName (null when the actor has no display name or is a guest) and ActorRole (Applicant, Requester,
// Priest, ParishOffice or SuperAdmin).

namespace ParishLife.Api.DTOs.Requests;

public class RequestProgressStepDto
{
    public string Action { get; set; } = string.Empty;

    public DateTimeOffset At { get; set; }

    public string? ActorName { get; set; } = null;

    public string ActorRole { get; set; } = string.Empty;
}
