// Purpose: Defines persisted account/security state separately from parish Person records; LoginAlias retains its
// legacy field shape.
// Main members: AccountSession, LoginAlias, MfaChallenge, ParishUser (including registered passkeys, linked external logins, the operator suspension flag, ClosedAt, the accepted terms version, VerifiedAt and AuthenticatorEnabledAt).

using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Identity;

namespace ParishLife.Api.Identity;

public sealed class ParishUser : IdentityUser
{
    public string DisplayName { get; set; } = "";
    public bool Active { get; set; }
    // Set only by a platform operator's recorded suspension; a suspended account is also inactive and cannot finish registration again.
    public bool Suspended { get; set; }
    public bool PlatformOperator { get; set; }
    // Set when the person closed the account themselves (AccountClosureService); the identity is then anonymized and inactive for good.
    public DateTimeOffset? ClosedAt { get; set; }
    // Which terms and privacy version the person accepted when the account was made (AccountService.TermsVersion), and when.
    public string? TermsVersion { get; set; }
    public DateTimeOffset? TermsAcceptedAt { get; set; }
    public bool IdentityVerified { get; set; }
    public string? AuthenticatorKey { get; set; }
    public string? ProtectedRecoveryCodes { get; set; }
    public string? ContactVerificationReference { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    // When the account was first verified (email code, external provider or the operator's identity check) and when its current
    // authenticator was turned on; shown to super admins in Platform (owner, 2 December 2026). Older accounts carry neither.
    public DateTimeOffset? VerifiedAt { get; set; }
    public DateTimeOffset? AuthenticatorEnabledAt { get; set; }
    public List<ParishLife.Api.Models.AccountPasskey> Passkeys { get; set; } = [];
    public List<ParishLife.Api.Models.AccountExternalLogin> ExternalLogins { get; set; } = [];

    [JsonIgnore]
    public string? PersistenceVersion { get; set; }
}

public sealed record LoginAlias(string AccountId, string NormalizedEmail, bool Active, string Kind = "email");
public sealed record AccountSession(string Id, string AccountId, string SecurityStamp, DateTimeOffset CreatedAt, DateTimeOffset ExpiresAt, bool Revoked = false, string AuthenticationMethod = "legacy");
public sealed record MfaChallenge(string Id, string AccountId, string SecurityStamp, DateTimeOffset ExpiresAt, bool Consumed = false);
