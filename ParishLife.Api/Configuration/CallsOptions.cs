// Purpose: the Calls settings section: STUN servers, an optional self-hosted TURN server and an optional Cloudflare TURN relay.
// Main members: IceServers, TurnUrls, TurnSecret, CloudflareTurnKeyId, CloudflareTurnToken (secrets come from App Service/Key Vault
// references, never appsettings), From (binds the section) and ConfigurationProblem (startup check: half of a pair, or a TURN address
// that is not turn:/turns:).

namespace ParishLife.Api.Configuration;

public class CallsOptions
{
    public string[] IceServers { get; set; } = [];

    public string[] TurnUrls { get; set; } = [];

    public string? TurnSecret { get; set; }

    public string? CloudflareTurnKeyId { get; set; }

    public string? CloudflareTurnToken { get; set; }

    public static CallsOptions From(IConfiguration configuration) => configuration.GetSection("Calls").Get<CallsOptions>() ?? new();

    // Null when each pair is complete or absent and every TURN address is turn: or turns:; otherwise a message naming the settings.
    public string? ConfigurationProblem()
    {
        if (TurnUrls.Length == 0 != string.IsNullOrWhiteSpace(TurnSecret))
            return "Calls needs both Calls:TurnUrls and Calls:TurnSecret, or neither; only one is set.";
        if (string.IsNullOrWhiteSpace(CloudflareTurnKeyId) != string.IsNullOrWhiteSpace(CloudflareTurnToken))
            return "Calls needs both Calls:CloudflareTurnKeyId and Calls:CloudflareTurnToken, or neither; only one is set.";
        return TurnUrls.All(url => url.StartsWith("turn:", StringComparison.Ordinal) || url.StartsWith("turns:", StringComparison.Ordinal))
            ? null : "Calls:TurnUrls takes turn: or turns: addresses only.";
    }
}
