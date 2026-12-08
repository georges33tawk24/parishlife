// Purpose: checks current account eligibility and fresh password/authenticator proofs for account-security workflows.
// Main functions: CurrentAsync, RequireMfaAsync, FreshPersonalProofAsync, PasswordAsync, PasswordOrFreshSignInAsync, AuthenticatorAsync, VerifyAsync, FailAsync, IsEligibleOperatorAsync, IsVerifiedMfaAccountAsync;
// password proof uses the configured Identity hasher without persisting a legacy rehash before the complete protected transaction.

using System.Security.Claims;
using Microsoft.AspNetCore.Identity;
using ParishLife.Api.Identity;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;

namespace ParishLife.Api.Services.Accounts;

public class MfaAccountAccess(ParishUserManager users, SignInManager<ParishUser> signIn,
    IUserStore<ParishUser> store, ICurrentActor actor, IHttpContextAccessor context, AccountSessionService sessions, TimeProvider clock)
{
    // How recent a sign-in must be to stand in for the password an account without one cannot give (owner, 8 December 2026).
    public static readonly TimeSpan FreshSignIn = TimeSpan.FromMinutes(15);

    internal IUserAuthenticatorKeyStore<ParishUser> AuthenticatorStore => (IUserAuthenticatorKeyStore<ParishUser>)store;
    internal IUserTwoFactorRecoveryCodeStore<ParishUser> RecoveryStore => (IUserTwoFactorRecoveryCodeStore<ParishUser>)store;
    internal bool RecoverySession => context.HttpContext?.User.HasClaim("amr", "recovery") == true;

    internal async Task<ParishUser> CurrentAsync(CancellationToken ct)
    {
        var user = await store.FindByIdAsync(actor.AccountId, ct);
        if (user is not { Active: true } || !AccountVerification.IsVerified(user)
            || string.IsNullOrEmpty(user.SecurityStamp) || user.PersistenceVersion is null)
            throw new DomainException("account_unavailable", "The current account is unavailable.", FailureKind.Forbidden);
        return user;
    }

    internal async Task PasswordAsync(ParishUser user, string? password)
    {
        if (password is null || password.Length > 200 || !await signIn.CanSignInAsync(user) || await users.IsLockedOutAsync(user))
            throw InvalidProof();
        // CheckPasswordSignInAsync/CheckPasswordAsync may immediately persist a legacy rehash and security stamp.
        // A fresh proof must not change credentials before later authenticator proof and the final conditional batch.
        if (user.PasswordHash is not { } hash
            || users.PasswordHasher.VerifyHashedPassword(user, hash, password) == PasswordVerificationResult.Failed)
            await FailAsync(user);
    }

    // The current password, or, for an account that never set one (made with Google, Microsoft or a passkey), a sign-in of this very
    // session within FreshSignIn by a provider, a passkey, or the authenticator step that followed one. A recovery session never
    // counts. The password is never stored, fingerprinted or logged here.
    internal async Task PasswordOrFreshSignInAsync(ParishUser user, string? password, CancellationToken ct)
    {
        if (user.PasswordHash is not null)
        {
            await PasswordAsync(user, password);
            return;
        }
        if (RecoverySession || !await signIn.CanSignInAsync(user) || await users.IsLockedOutAsync(user))
            throw InvalidProof();
        var sid = context.HttpContext?.User.FindFirstValue("sid");
        var session = sid is null ? null : await sessions.FindValidAsync(user.Id, sid, user.SecurityStamp!, ct);
        if (session is not { AuthenticationMethod: "external" or "passkey" or "mfa" } || session.CreatedAt < clock.GetUtcNow() - FreshSignIn)
            throw new DomainException("fresh_sign_in_required",
                "This account has no ParishLife password. Sign out, sign in again with Google, Microsoft or your passkey, then try again within 15 minutes.",
                FailureKind.Forbidden);
    }

    internal async Task<ParishUser> RequireMfaAsync(CancellationToken ct)
    {
        var user = await CurrentAsync(ct);
        if (!user.TwoFactorEnabled || RecoverySession || context.HttpContext?.User.HasClaim("amr", "mfa") != true || await users.IsLockedOutAsync(user))
            throw new DomainException("mfa_required", "Sign in with your authenticator before performing this action.", FailureKind.Forbidden);
        return user;
    }

    // Personal sign-in-method changes: no selected capacity or recovery cookie; MFA/operator accounts need an MFA session plus fresh
    // password (or fresh sign-in, for an account without one) and authenticator proof; ordinary members prove the same first factor. Proofs never leave this method.
    internal async Task<ParishUser> FreshPersonalProofAsync(string? password, string? code, CancellationToken ct)
    {
        if (actor.ActingAppointmentId is not null || RecoverySession)
            throw new DomainException("personal_security_capacity_required", "Use a normal personal sign-in before changing sign-in methods.", FailureKind.Forbidden);
        var user = await CurrentAsync(ct);
        if (await users.IsLockedOutAsync(user))
            throw new DomainException("account_unavailable", "The current account is unavailable.", FailureKind.Forbidden);
        if (user.TwoFactorEnabled || user.PlatformOperator)
        {
            user = await RequireMfaAsync(ct);
            await PasswordOrFreshSignInAsync(user, password, ct);
            await AuthenticatorAsync(user, code);
        }
        else
            await PasswordOrFreshSignInAsync(user, password, ct);
        return user;
    }

    internal async Task AuthenticatorAsync(ParishUser user, string? code)
    {
        if (!user.TwoFactorEnabled || !await VerifyAsync(user, code))
            await FailAsync(user);
    }

    internal Task<bool> VerifyAsync(ParishUser user, string? code) => code is null || code.Length is < 6 or > 12
        ? Task.FromResult(false)
        : users.VerifyTwoFactorTokenAsync(user, TokenOptions.DefaultAuthenticatorProvider,
            code.Replace(" ", "", StringComparison.Ordinal).Replace("-", "", StringComparison.Ordinal));

    internal async Task FailAsync(ParishUser user)
    {
        _ = await users.AccessFailedAsync(user);
        throw InvalidProof();
    }

    internal async Task<bool> IsEligibleOperatorAsync(string accountId, CancellationToken ct)
    {
        var user = await store.FindByIdAsync(accountId, ct);
        return user is { Active: true, PlatformOperator: true, TwoFactorEnabled: true }
            && AccountVerification.IsVerified(user) && !await users.IsLockedOutAsync(user);
    }

    internal async Task<bool> IsVerifiedMfaAccountAsync(string accountId, CancellationToken ct)
    {
        var user = await store.FindByIdAsync(accountId, ct);
        return user is { Active: true, TwoFactorEnabled: true } && AccountVerification.IsVerified(user)
            && !await users.IsLockedOutAsync(user);
    }

    private static DomainException InvalidProof() => new("credentials_invalid", "Current credentials could not be verified.", FailureKind.Forbidden);
}
