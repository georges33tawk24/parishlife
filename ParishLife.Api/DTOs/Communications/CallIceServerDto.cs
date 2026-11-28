// Purpose: one STUN or TURN server a browser may use to connect a call, with the short-lived relay credentials a TURN server needs.
// Main members: Urls, Username and Credential (empty for STUN).

namespace ParishLife.Api.DTOs.Communications;

public class CallIceServerDto
{
    public string[] Urls { get; set; } = Array.Empty<string>();

    public string? Username { get; set; } = null;

    public string? Credential { get; set; } = null;
}
