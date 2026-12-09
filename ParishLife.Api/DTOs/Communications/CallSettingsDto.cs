// Purpose: the WebRTC settings the portal uses for calls: the STUN servers from configuration (Calls:IceServers) and any configured TURN
// relay (a self-hosted server or Cloudflare's) with short-lived credentials.
// Main members: IceServers.

namespace ParishLife.Api.DTOs.Communications;

public class CallSettingsDto
{
    public CallIceServerDto[] IceServers { get; set; } = Array.Empty<CallIceServerDto>();
}
