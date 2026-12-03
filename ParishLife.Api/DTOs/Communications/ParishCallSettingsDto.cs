// Purpose: a parish's call switches as the portal reads them: the chat's call buttons show only what is on, and the settings screen
// edits them.
// Main members: ParishId, VideoCalls, VoiceCalls and UpdatedAt (null while the parish keeps the defaults).

namespace ParishLife.Api.DTOs.Communications;

public class ParishCallSettingsDto
{
    public string ParishId { get; set; } = string.Empty;

    public bool VideoCalls { get; set; } = true;

    public bool VoiceCalls { get; set; } = true;

    public DateTimeOffset? UpdatedAt { get; set; } = null;
}
