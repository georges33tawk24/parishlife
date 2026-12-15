// Purpose: represents an inbox conversation: a member with the parish office, a direct staff conversation with named participants, or two super admins.
// Main members: Id, ParishId, Kind, Subject, ParticipantAccountIds, CreatedBy, dates, latest tracked notice pointers, and DeletedAt/DeletedBy
// (a super admin deleted it: hidden from everyone, still stored; owner, 15 December 2026).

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

    // Set when a super admin deleted the chat: nobody sees it or writes in it any more, but it and its messages stay stored.
    public DateTimeOffset? DeletedAt { get; set; } = null;

    public string? DeletedBy { get; set; } = null;
}
