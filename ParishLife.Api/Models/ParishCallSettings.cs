// Purpose: whether a parish allows video calls and voice calls in its chats (owner, 2 December 2026). A parish without this record
// allows both, as before the switches existed.
// Main members: ParishId, VideoCalls, VoiceCalls, UpdatedBy and UpdatedAt.

namespace ParishLife.Api.Models;

public class ParishCallSettings
{
    public string ParishId { get; set; } = string.Empty;

    public bool VideoCalls { get; set; } = true;

    public bool VoiceCalls { get; set; } = true;

    public string UpdatedBy { get; set; } = string.Empty;

    public DateTimeOffset UpdatedAt { get; set; }
}
