// Purpose: one WebRTC network candidate (a way one side of a call can be reached), passed to the other side as it is found.
// Main members: Candidate (the browser's candidate line), SdpMid and SdpMLineIndex (which media section it belongs to).

using System.ComponentModel.DataAnnotations;

namespace ParishLife.Api.DTOs.Communications;

public class CallCandidateDto
{
    [Required]
    [StringLength(1024)]
    public string Candidate { get; set; } = string.Empty;

    [StringLength(64)]
    public string? SdpMid { get; set; }

    [Range(0, 64)]
    public int? SdpMLineIndex { get; set; }
}
