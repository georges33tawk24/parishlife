// Purpose: the one place that says how long an account password may be, for sign-up, password change, add and reset
// (owner, 2 December 2026: at least 8 characters instead of 16). Length stays the only composition rule; the breached-password
// check and lockout still apply. The private operator bootstrap keeps its own stricter rule (SuperAdminBootstrapService).
// Main members: MinimumLength, MaximumLength, IsAcceptedLength.

namespace ParishLife.Api.Identity;

public static class PasswordRules
{
    public const int MinimumLength = 8;
    public const int MaximumLength = 200;

    public static bool IsAcceptedLength(string? password) =>
        password is not null && password.Length is >= MinimumLength and <= MaximumLength;
}
