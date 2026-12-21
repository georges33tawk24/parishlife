// Purpose: lets a super admin give a locked-out person a way back in (owner, 21 December 2026): the super admin types a new password,
// may put in a new sign-in email (treated as confirmed, because the super admin vouches for the person) and may remove the person's
// authenticator so they set up a new one. Refused for the super admin's own account, for other super admins (operator accounts change
// only through the private operator procedure), for a deleted (closed) account and for one that never verified (delete that instead).
// Every reset asks for the super admin's own password and authenticator code. One account-partition transaction stores the new password
// hash, the new security stamp (every session of the person ends at once, and any pending emailed code stops working), the cleared lockout
// and the "SignInReset" status change with its audit row. The new email's sign-in names are claimed before the commit and the old ones
// released after it, as an email change does (ContactVerificationService). The password, the email and the proofs never enter the
// fingerprint, receipt or audit; the history says only what kind of change was made.
// Main functions: ResetAsync; helpers Email and RequireAsync.

using System.Net.Mail;
using Microsoft.AspNetCore.Identity;
using ParishLife.Api.DTOs.Administration;
using ParishLife.Api.Identity;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Accounts;

namespace ParishLife.Api.Services.Administration;

public class OperatorSignInResetService(IRecordTransactions records, IPlatformAccess platform, MfaAccountAccess proof, ICurrentActor actor,
    TimeProvider clock, IUserStore<ParishUser> identities, ParishUserManager users)
{
    public async Task<AccountStatusChangeDto> ResetAsync(string accountId, OperatorSignInResetDto request, CancellationToken ct)
    {
        await proof.RequireMfaAsync(ct);
        await platform.RequireOperatorAsync(ct);
        var reason = Guard.Reason(request.Reason, "Sign-in reset for a person who could not sign in.");
        var newEmail = string.IsNullOrWhiteSpace(request.NewEmail) ? null : Email(request.NewEmail);
        // only the kind of change enters the fingerprint: never the password, the email or the proofs
        var op = actor.CreateOperation(request.OperationId, new
        {
            Kind = "account.sign_in_reset", AccountId = accountId, request.Version, Reason = reason, request.RemoveAuthenticator, EmailChanged = newEmail is not null
        }, clock, "account-sign-in-reset:v1:" + accountId);
        var scope = RecordScopes.Account(accountId);
        if (await records.ReplayAsync<CommandResult>(scope, op, ct) is { } prior)
            return await ReadAsync(accountId, prior.Id, ct);
        if (accountId == actor.AccountId)
            throw new DomainException("independent_operator_required", "Change your own password in My account.", FailureKind.Forbidden);
        var row = await PlatformDirectoryService.ReadAccountAsync(records, accountId, ct);
        var user = row.Value;
        if (user.PlatformOperator)
            throw new DomainException("operator_account_protected", "Platform operator accounts are changed only through the private operator procedure.", FailureKind.Forbidden);
        if (row.Version != Versions.Require(request.Version))
            throw new DomainException("write_conflict", "The account changed; reload it before resetting its sign-in.", FailureKind.Conflict);
        if (user.ClosedAt is not null)
            throw new DomainException("invalid_state", "This account was deleted and cannot be brought back.", FailureKind.Conflict);
        if (!AccountVerification.IsVerified(user))
            throw new DomainException("invalid_state", "This account never verified its email. Delete it and let the person register again.", FailureKind.Conflict);
        await proof.FreshPersonalProofAsync(request.CurrentPassword, request.CurrentCode, ct);

        if (!PasswordRules.IsAcceptedLength(request.NewPassword))
            throw new DomainException("invalid_password", "New password must contain 8–200 characters.");
        var staged = await users.StagePasswordAsync(user, request.NewPassword); // also issues the new security stamp
        BreachedPasswordValidator.ThrowIfBreached(staged);
        if (!staged.Succeeded)
            throw new DomainException("new_password_rejected", "The proposed password does not satisfy the configured password policy.");
        var parts = new List<string> { "password set" };
        if (request.RemoveAuthenticator && (user.TwoFactorEnabled || user.AuthenticatorKey is not null))
        {
            user.TwoFactorEnabled = false;
            user.AuthenticatorKey = null;
            user.ProtectedRecoveryCodes = null;
            user.AuthenticatorEnabledAt = null;
            parts.Add("authenticator removed");
        }

        var oldEmail = user.NormalizedEmail;
        var oldUserName = user.NormalizedUserName;
        var normalizedEmail = newEmail is null ? null : users.NormalizeEmail(newEmail);
        var emailChanges = normalizedEmail is not null && normalizedEmail != oldEmail;
        var userNameFollowsEmail = emailChanges && oldEmail is not null && oldUserName == oldEmail;
        var claimed = new List<(string Kind, string Value)>();
        var store = identities as CosmosIdentityStore;
        AccountStatusChange change;
        try
        {
            if (emailChanges)
            {
                var aliases = userNameFollowsEmail ? new[] { ("email", normalizedEmail!), ("username", users.NormalizeName(newEmail)!) } : [("email", normalizedEmail!)];
                foreach (var alias in aliases)
                {
                    if (store is not null && !await store.ClaimAliasAsync(user.Id, alias.Item1, alias.Item2, ct))
                        throw new DomainException("email_unavailable", "Another account already uses this email address.", FailureKind.Conflict);
                    claimed.Add(alias);
                }
                user.Email = newEmail;
                user.NormalizedEmail = normalizedEmail;
                user.EmailConfirmed = true; // the super admin vouches for the person
                if (userNameFollowsEmail)
                {
                    user.UserName = newEmail;
                    user.NormalizedUserName = users.NormalizeName(newEmail);
                }
                parts.Add("email changed");
            }
            user.AccessFailedCount = 0;
            user.LockoutEnd = null;
            user.SecurityStamp = users.CreateSecurityStamp(); // every session of the person ends at once
            change = new AccountStatusChange
            {
                Id = op.Id, AccountId = accountId, Action = "SignInReset", Reason = reason + " (" + string.Join(", ", parts) + ")", By = actor.AccountId, At = op.At
            };
            await records.CommitAsync(scope, op, "identity.sign_in_reset_by_operator", accountId,
                [RecordChange.Replace("account", "account", user, row.Version), RecordChange.Create("accountStatusChange:" + change.Id, "accountStatusChange", change)],
                new CommandResult { Id = change.Id, Status = change.Action }, ct, reason);
        }
        catch
        {
            // only before the commit: the new names are given back when the account never took them
            if (store is not null)
                foreach (var alias in claimed)
                    await store.ReleaseAliasAsync(user.Id, alias.Kind, alias.Value, CancellationToken.None);
            throw;
        }
        // after the commit the account uses the new names; a failed release of the old ones leaves only an index the sign-in lookups ignore
        if (store is not null && emailChanges)
        {
            if (oldEmail is not null)
                await store.ReleaseAliasAsync(user.Id, "email", oldEmail, ct);
            if (userNameFollowsEmail)
                await store.ReleaseAliasAsync(user.Id, "username", oldUserName!, ct);
        }
        return Project(change);
    }

    private static string Email(string value)
    {
        var email = Guard.Text(value, "Email", 254);
        if (!MailAddress.TryCreate(email, out var parsed) || parsed.Address != email)
            throw new DomainException("invalid_email", "A valid email address is required.");
        return email;
    }

    private async Task<AccountStatusChangeDto> ReadAsync(string accountId, string id, CancellationToken ct)
    {
        var row = await records.ReadAsync<AccountStatusChange>(RecordScopes.Account(accountId), "accountStatusChange:" + id, ct);
        return row is not null && row.Value.AccountId == accountId ? Project(row.Value) : throw DomainException.NotFound("status change");
    }

    private static AccountStatusChangeDto Project(AccountStatusChange value) => new()
    {
        Id = value.Id, AccountId = value.AccountId, Action = value.Action, Reason = value.Reason, By = value.By, At = value.At
    };
}
