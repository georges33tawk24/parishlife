// Purpose: lets a current MFA platform operator suspend or reinstate another sign-in account without deleting anything. Suspension makes the
// account inactive and rotates its security stamp, so every existing session (recovery sessions included) stops at once and every eligibility
// check that requires an active account refuses it; people, records, grants and appointments are left untouched.
// A super admin also makes another verified account with an authenticator a super admin, or removes that from another account
// (owner, 28 November 2026: add Charbel Gemayel like Georges and Colin); the change is recorded with its reason like a status change.
// It deletes only an account that was never verified (DeleteUnverifiedAsync, owner, 2 December 2026). Reasons are optional: a blank one is
// recorded as a default reason, so the history and audit always say something.
// It closes a verified account for good (CloseAsync, owner, 10 December 2026) exactly as its owner would (AccountClosureService), with the
// super admin's own fresh password and authenticator code and the word CLOSE.
// Main functions: SuspendAsync, ReinstateAsync, MakeOperatorAsync, RemoveOperatorAsync, CloseAsync, DeleteUnverifiedAsync and HistoryAsync; ChangeAsync
// commits the account, the immutable status change, the receipt and the audit row in the account's own partition with the caller's version
// and operation id. Only a closure carries credentials; they never enter its fingerprint, receipt or audit.

using Microsoft.AspNetCore.Identity;
using ParishLife.Api.DTOs.Administration;
using ParishLife.Api.Identity;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Accounts;

namespace ParishLife.Api.Services.Administration;

public class AccountStatusService(IRecordTransactions records, IPlatformAccess platform, MfaAccountAccess proof, ICurrentActor actor, TimeProvider clock,
    IUserStore<ParishUser> identities, AccountClosureService closure)
{
    private static string Key(string id) => "accountStatusChange:" + id;

    public Task<AccountStatusChangeDto> SuspendAsync(string accountId, AccountStatusActionDto request, CancellationToken ct)
        => ChangeAsync(accountId, request, suspend: true, ct);

    public Task<AccountStatusChangeDto> ReinstateAsync(string accountId, AccountStatusActionDto request, CancellationToken ct)
        => ChangeAsync(accountId, request, suspend: false, ct);

    public Task<AccountStatusChangeDto> MakeOperatorAsync(string accountId, AccountStatusActionDto request, CancellationToken ct)
        => OperatorAsync(accountId, request, grant: true, ct);

    public Task<AccountStatusChangeDto> RemoveOperatorAsync(string accountId, AccountStatusActionDto request, CancellationToken ct)
        => OperatorAsync(accountId, request, grant: false, ct);

    // A super admin passes every check (IPlatformAccess), so the account must be a real, verified person who signs in with an authenticator.
    private async Task<AccountStatusChangeDto> OperatorAsync(string accountId, AccountStatusActionDto request, bool grant, CancellationToken ct)
    {
        await RequireAsync(ct);
        var reason = Guard.Reason(request.Reason, grant ? "Made a super admin." : "Super admin removed.");
        var op = actor.CreateOperation(request.OperationId, new { Kind = grant ? "account.operator.grant" : "account.operator.remove", AccountId = accountId, request.Version, Reason = reason },
            clock, "account-operator:v1:" + accountId);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Account(accountId), op, ct) is { } prior)
            return await ReadAsync(accountId, prior.Id, ct);
        if (accountId == actor.AccountId)
            throw new DomainException("independent_operator_required", "Another super admin must change your own super admin status.", FailureKind.Forbidden);
        var row = await PlatformDirectoryService.ReadAccountAsync(records, accountId, ct);
        var user = row.Value;
        if (row.Version != Versions.Require(request.Version))
            throw new DomainException("write_conflict", "The account changed; reload it before changing it.", FailureKind.Conflict);
        if (grant && (!user.Active || user.Suspended || !AccountVerification.IsVerified(user)))
            throw new DomainException("invalid_state", "Only an active, verified account can become a super admin.", FailureKind.Conflict);
        if (grant && !user.TwoFactorEnabled)
            throw new DomainException("mfa_required", "Ask them to turn on the authenticator (two-step sign-in) in My account first.", FailureKind.Conflict);
        if (user.PlatformOperator == grant)
            throw new DomainException("invalid_state", grant ? "This account is already a super admin." : "This account is not a super admin.", FailureKind.Conflict);
        user.PlatformOperator = grant;
        user.SecurityStamp = Guid.NewGuid().ToString("N"); // signs them in again with the new standing
        var change = new AccountStatusChange
        {
            Id = op.Id, AccountId = accountId, Action = grant ? "MadeSuperAdmin" : "RemovedSuperAdmin", Reason = reason, By = actor.AccountId, At = op.At
        };
        await records.CommitAsync(RecordScopes.Account(accountId), op, grant ? "account.operator_granted" : "account.operator_removed", accountId,
            [RecordChange.Replace("account", "account", user, row.Version), RecordChange.Create(Key(change.Id), "accountStatusChange", change)],
            new CommandResult { Id = change.Id, Status = change.Action }, ct, reason);
        return Project(change);
    }

    // A super admin deletes an account that was never verified (owner, 2 December 2026: "today accounts can only be suspended"). Such an
    // account cannot sign in, follow a parish, be granted access, appointed or linked to a person (every one of those needs a verified
    // account), so nothing in a parish refers to it. A verified account is suspended instead, and its owner closes it themselves
    // (AccountClosureService). The account document and its pending email confirmation go; the "Deleted" status change, the receipt and
    // the audit row stay in the account's partition. Its email and username are then free to register again.
    public async Task<AccountStatusChangeDto> DeleteUnverifiedAsync(string accountId, AccountStatusActionDto request, CancellationToken ct)
    {
        await RequireAsync(ct);
        var reason = Guard.Reason(request.Reason, "Never verified.");
        var op = actor.CreateOperation(request.OperationId, new { Kind = "account.delete", AccountId = accountId, request.Version, Reason = reason },
            clock, "account-delete:v1:" + accountId);
        var scope = RecordScopes.Account(accountId);
        if (await records.ReplayAsync<CommandResult>(scope, op, ct) is { } prior)
            return await ReadAsync(accountId, prior.Id, ct);
        if (accountId == actor.AccountId)
            throw new DomainException("independent_operator_required", "You cannot delete your own account here.", FailureKind.Forbidden);
        var row = await PlatformDirectoryService.ReadAccountAsync(records, accountId, ct);
        var user = row.Value;
        if (user.PlatformOperator)
            throw new DomainException("operator_account_protected", "Platform operator accounts are changed only through the private operator procedure.", FailureKind.Forbidden);
        if (row.Version != Versions.Require(request.Version))
            throw new DomainException("write_conflict", "The account changed; reload it before deleting it.", FailureKind.Conflict);
        if (AccountVerification.IsVerified(user) || user.ClosedAt is not null)
            throw new DomainException("account_verified", "A verified account is suspended or closed, not deleted.", FailureKind.Conflict);
        var change = new AccountStatusChange { Id = op.Id, AccountId = accountId, Action = "Deleted", Reason = reason, By = actor.AccountId, At = op.At };
        var changes = new List<RecordChange> { RecordChange.Remove("account", row.Version) };
        if (await records.ReadAsync<ContactVerification>(scope, "contactVerification:ConfirmEmail", ct) is { } pending)
            changes.Add(RecordChange.Remove("contactVerification:ConfirmEmail", pending.Version));
        changes.Add(RecordChange.Create(Key(change.Id), "accountStatusChange", change));
        await records.CommitAsync(scope, op, "account.deleted_unverified", accountId, changes, new CommandResult { Id = change.Id, Status = change.Action }, ct, reason);
        // the login names go after the account: a failed release leaves an index the sign-in lookups already ignore (no account behind it)
        if (identities is CosmosIdentityStore cosmos)
        {
            if (user.NormalizedEmail is { } email)
                await cosmos.ReleaseAliasAsync(accountId, "email", email, ct);
            if (user.NormalizedUserName is { } name)
                await cosmos.ReleaseAliasAsync(accountId, "username", name, ct);
        }
        return Project(change);
    }

    // Closes a verified account for good. Refused for a super admin's account, for one that still holds a parish, archdiocese, ministry or
    // appointment (hand those over first), and for one that never verified (that one is deleted). Records parishes keep stay with them.
    public async Task<AccountStatusChangeDto> CloseAsync(string accountId, OperatorCloseAccountDto request, CancellationToken ct)
    {
        await RequireAsync(ct);
        if (request.Confirmation != "CLOSE")
            throw new DomainException("closure_confirmation_required", "Type CLOSE to confirm that the account should be closed.");
        var reason = Guard.Reason(request.Reason, "No reason given.");
        // the confirmation word and proofs stay out of the fingerprint
        var op = actor.CreateOperation(request.OperationId, new { Kind = "account.close.operator", AccountId = accountId, request.Version, Reason = reason },
            clock, "account-close-operator:v1:" + accountId);
        var scope = RecordScopes.Account(accountId);
        if (await records.ReplayAsync<CommandResult>(scope, op, ct) is { } prior)
        {
            await closure.RemovePersonalContentAsync(accountId, ct);
            return await ReadAsync(accountId, prior.Id, ct);
        }
        if (accountId == actor.AccountId)
            throw new DomainException("independent_operator_required", "You cannot close your own account here.", FailureKind.Forbidden);
        var row = await PlatformDirectoryService.ReadAccountAsync(records, accountId, ct);
        if (row.Value.PlatformOperator)
            throw new DomainException("operator_account_protected", "Platform operator accounts are changed only through the private operator procedure.", FailureKind.Forbidden);
        if (row.Version != Versions.Require(request.Version))
            throw new DomainException("write_conflict", "The account changed; reload it before closing it.", FailureKind.Conflict);
        if (row.Value.ClosedAt is not null)
            throw new DomainException("invalid_state", "This account is already closed.", FailureKind.Conflict);
        if (!AccountVerification.IsVerified(row.Value))
            throw new DomainException("invalid_state", "This account never verified its email. Delete it instead.", FailureKind.Conflict);
        await proof.FreshPersonalProofAsync(request.CurrentPassword, request.CurrentCode, ct);
        var change = new AccountStatusChange { Id = op.Id, AccountId = accountId, Action = "Closed", Reason = reason, By = actor.AccountId, At = op.At };
        await closure.CloseForOperatorAsync(row, op, RecordChange.Create(Key(change.Id), "accountStatusChange", change),
            new CommandResult { Id = change.Id, Status = change.Action }, reason, ct);
        return Project(change);
    }

    public async Task<Page<AccountStatusChangeDto>> HistoryAsync(string accountId, int size, string? cursor, CancellationToken ct)
    {
        await RequireAsync(ct);
        await PlatformDirectoryService.ReadAccountAsync(records, accountId, ct);
        var page = await records.PageAsync<AccountStatusChange>(RecordScopes.Account(accountId), "accountStatusChange", size, cursor, ct);
        return new Page<AccountStatusChangeDto>
        {
            Items = page.Items.Select(r => r.Value).Where(v => v.AccountId == accountId).OrderByDescending(v => v.At).Select(Project).ToArray(),
            ContinuationToken = page.ContinuationToken
        };
    }

    private async Task<AccountStatusChangeDto> ChangeAsync(string accountId, AccountStatusActionDto request, bool suspend, CancellationToken ct)
    {
        await RequireAsync(ct);
        var reason = Guard.Reason(request.Reason, "No reason given.");
        var op = actor.CreateOperation(request.OperationId, new { Kind = suspend ? "account.suspend" : "account.reinstate", AccountId = accountId, request.Version, Reason = reason },
            clock, "account-status:v1:" + accountId);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Account(accountId), op, ct) is { } prior)
            return await ReadAsync(accountId, prior.Id, ct);
        if (accountId == actor.AccountId)
            throw new DomainException("independent_operator_required", "Another platform operator must change the status of your own account.", FailureKind.Forbidden);
        var row = await PlatformDirectoryService.ReadAccountAsync(records, accountId, ct);
        var user = row.Value;
        // Operator accounts are created and maintained only through the private operator procedure, never suspended from the list.
        if (user.PlatformOperator)
            throw new DomainException("operator_account_protected", "Platform operator accounts are changed only through the private operator procedure.", FailureKind.Forbidden);
        if (row.Version != Versions.Require(request.Version))
            throw new DomainException("write_conflict", "The account changed; reload it before changing its status.", FailureKind.Conflict);
        if (suspend ? !user.Active || user.Suspended : !user.Suspended)
            throw new DomainException("invalid_state", suspend ? "Only an active account can be suspended." : "Only a suspended account can be reinstated.", FailureKind.Conflict);
        user.Suspended = suspend;
        user.Active = !suspend;
        user.SecurityStamp = Guid.NewGuid().ToString("N");
        var change = new AccountStatusChange
        {
            Id = op.Id, AccountId = accountId, Action = suspend ? "Suspended" : "Reinstated", Reason = reason, By = actor.AccountId, At = op.At
        };
        await records.CommitAsync(RecordScopes.Account(accountId), op, suspend ? "account.suspended" : "account.reinstated", accountId,
            [RecordChange.Replace("account", "account", user, row.Version), RecordChange.Create(Key(change.Id), "accountStatusChange", change)],
            new CommandResult { Id = change.Id, Status = change.Action }, ct, reason);
        return Project(change);
    }

    private async Task RequireAsync(CancellationToken ct)
    {
        await proof.RequireMfaAsync(ct);
        await platform.RequireOperatorAsync(ct);
    }

    private async Task<AccountStatusChangeDto> ReadAsync(string accountId, string id, CancellationToken ct)
    {
        var row = await records.ReadAsync<AccountStatusChange>(RecordScopes.Account(accountId), Key(id), ct);
        return row is not null && row.Value.AccountId == accountId ? Project(row.Value)
            : throw DomainException.NotFound("status change");
    }

    private static AccountStatusChangeDto Project(AccountStatusChange value) => new()
    {
        Id = value.Id, AccountId = value.AccountId, Action = value.Action, Reason = value.Reason, By = value.By, At = value.At
    };
}
