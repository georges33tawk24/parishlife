// Purpose: a parish's switches for video calls and voice calls (owner, 2 December 2026). Whoever manages the parish's settings
// (settings.manage, with the authenticator) reads and changes them; the two people of a chat read them for that chat, so its call buttons
// show only what is on; CallService refuses a call of a kind the parish has turned off.
// Main functions: GetAsync (the manager's view, the defaults when never set), ForConversationAsync (a chat's participant's view),
// SetAsync (versioned, idempotent, audited) and RequireAllowedAsync.

using ParishLife.Api.DTOs.Communications;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Interfaces.Services.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Accounts;

namespace ParishLife.Api.Services.Communications;

public class ParishCallSettingsService(IRecordTransactions records, IParishAccess access, MfaAccountAccess proof, ICurrentActor actor, TimeProvider clock,
    InboxService inbox)
{
    internal const string Key = "call-settings";

    public async Task<Versioned<ParishCallSettingsDto>> GetAsync(string parish, CancellationToken ct)
    {
        await RequireManagerAsync(parish, ct);
        return await ReadAsync(parish, ct);
    }

    // Only someone who can open the chat learns its parish's switches (a stranger gets the chat's "not found").
    public async Task<ParishCallSettingsDto> ForConversationAsync(string parish, string conversation, CancellationToken ct)
    {
        await inbox.AccessibleAsync(parish, conversation, ct);
        return (await ReadAsync(parish, ct)).Value;
    }

    public async Task<Versioned<ParishCallSettingsDto>> SetAsync(string parish, SetParishCallSettingsDto request, CancellationToken ct)
    {
        await RequireManagerAsync(parish, ct);
        var op = actor.CreateOperation(request.OperationId, request, clock, "parish-call-settings:" + parish);
        if (await records.ReplayAsync<CommandResult>(RecordScopes.Parish(parish), op, ct) is not null)
            return await ReadAsync(parish, ct);
        var previous = await records.ReadAsync<ParishCallSettings>(RecordScopes.Parish(parish), Key, ct);
        if (previous is null && !string.IsNullOrEmpty(request.Version) || previous is not null && previous.Version != Versions.Require(request.Version))
            throw new DomainException("write_conflict", "The call settings changed; reload them before saving.", FailureKind.Conflict);
        var value = new ParishCallSettings
        {
            ParishId = parish, VideoCalls = request.VideoCalls, VoiceCalls = request.VoiceCalls, UpdatedBy = actor.AccountId, UpdatedAt = op.At
        };
        await RequireManagerAsync(parish, ct);
        await records.CommitAsync(RecordScopes.Parish(parish), op, "parish.call_settings_changed", parish,
            [previous is null ? RecordChange.Create(Key, "parishCallSettings", value) : RecordChange.Replace(Key, "parishCallSettings", value, previous.Version)],
            new CommandResult { Id = parish, Status = (value.VideoCalls ? "Video" : "NoVideo") + "," + (value.VoiceCalls ? "Voice" : "NoVoice") }, ct);
        return await ReadAsync(parish, ct);
    }

    // Placing a call (the caller's access to the chat is already checked): refused with a clear message when the parish has turned this
    // kind of call off.
    public async Task RequireAllowedAsync(string parish, bool video, CancellationToken ct)
    {
        var settings = (await ReadAsync(parish, ct)).Value;
        if (video && !settings.VideoCalls)
            throw new DomainException("calls_disabled", "Video calls are turned off in this parish.", FailureKind.Forbidden);
        if (!video && !settings.VoiceCalls)
            throw new DomainException("calls_disabled", "Voice calls are turned off in this parish.", FailureKind.Forbidden);
    }

    private async Task<Versioned<ParishCallSettingsDto>> ReadAsync(string parish, CancellationToken ct)
    {
        var row = await records.ReadAsync<ParishCallSettings>(RecordScopes.Parish(parish), Key, ct);
        return new Versioned<ParishCallSettingsDto>
        {
            Version = row?.Version ?? string.Empty,
            Value = new ParishCallSettingsDto
            {
                ParishId = parish, VideoCalls = row?.Value.VideoCalls ?? true, VoiceCalls = row?.Value.VoiceCalls ?? true, UpdatedAt = row?.Value.UpdatedAt
            }
        };
    }

    private async Task RequireManagerAsync(string parish, CancellationToken ct)
    {
        await proof.RequireMfaAsync(ct);
        await access.RequireAsync(parish, Permissions.SettingsManage, ct);
    }
}
