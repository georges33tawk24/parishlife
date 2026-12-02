// Purpose: turns a parish's video calls and voice calls on or off. Version is the current settings' version, or empty for a parish
// still on the defaults.
// Main members: OperationId, Version, VideoCalls and VoiceCalls.

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Communications;

public class SetParishCallSettingsDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [StringLength(1024)]
    public string? Version { get; set; } = null;

    public bool VideoCalls { get; set; } = true;

    public bool VoiceCalls { get; set; } = true;
}
