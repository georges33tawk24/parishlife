// Purpose: the WebRTC settings the portal uses for calls: the STUN servers from configuration (Calls:IceServers) and, when an
// Azure Communication Services resource is named (Calls:RelayEndpoint), its TURN relay servers with short-lived credentials.
// Main members: IceServers.

namespace ParishLife.Api.DTOs.Communications;

public class CallSettingsDto
{
    public CallIceServerDto[] IceServers { get; set; } = Array.Empty<CallIceServerDto>();
}
