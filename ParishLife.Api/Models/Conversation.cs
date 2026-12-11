// Purpose: represents an inbox conversation: a member with the parish office, a direct staff conversation with named participants, or two super admins.
// Main members: Id, ParishId, Kind, Subject, ParticipantAccountIds, CreatedBy, dates and latest tracked notice pointers.

namespace ParishLife.Api.Models;

public class Conversation
{
    public string Id { get; set; } = string.Empty;

    public List<string>? NotificationWorkIds { get; set; } = null;

    public string ParishId { get; set; } = string.Empty;

    // Office, Direct or Administration (super admins, AdministrationInbox).
    public string Kind { get; set; } = "Office";

    public string Subject { get; set; } = string.Empty;

    // Individual participants; Office conversations also include authorized office staff.
    public string[] ParticipantAccountIds { get; set; } = Array.Empty<string>();

    public string CreatedBy { get; set; } = string.Empty;

    public DateTimeOffset CreatedAt { get; set; }

    public DateTimeOffset LastMessageAt { get; set; }
}
