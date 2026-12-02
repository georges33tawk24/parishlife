// Purpose: the steps of a request's progress bar with who took each one (owner, 2 December 2026), from the request's own history. The
// applicant and the parish office read it (the same access as the case itself). Only applicant-visible steps are listed (submit,
// accept, return, decline, cancel, priest approval, date confirmation, completion and the applicant's own actions); triage, checklist,
// links, claims and handovers stay internal. Each actor is shown by display name and role only.
// Main functions: ListAsync; RoleOf decides the role: SuperAdmin (a platform operator), Applicant, Requester (a guest's own step),
// Priest (an effective priest appointment in the parish, or the priest approval itself) or ParishOffice.

using Microsoft.AspNetCore.Identity;
using ParishLife.Api.DTOs.Requests;
using ParishLife.Api.Identity;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;

namespace ParishLife.Api.Services.Requests;

public class RequestProgressService(RequestService requests, IRecordTransactions records, IUserStore<ParishUser> users, TimeProvider clock)
{
    private static readonly HashSet<string> Visible = new(StringComparer.Ordinal)
    {
        "submit", "accept", "return", "decline", "cancel", "clergy-approve", "confirm-date", "complete", "withdraw", "respond", "request-cancel"
    };

    public async Task<IReadOnlyList<RequestProgressStepDto>> ListAsync(string parish, string id, CancellationToken ct)
    {
        await requests.GetAsync(parish, id, ct); // the applicant's own case, or the office: anyone else gets "not found"
        var scope = RecordScopes.Parish(parish);
        var item = (await records.ReadAsync<ParishRequest>(scope, "request:" + id, ct))?.Value
            ?? throw new DomainException("resource_not_found", "The requested case is unavailable.", FailureKind.NotFound);
        var history = (await records.CollectAsync<RequestHistory>(scope, "requestChange", ct, 1000, RecordConditions.Equal("requestId", id)))
            .Select(r => r.Value).Where(h => Visible.Contains(h.Action)).OrderBy(h => h.At).ThenBy(h => h.Id, StringComparer.Ordinal).ToArray();
        var now = clock.GetUtcNow();
        var priests = (await records.CollectAsync<StaffAppointment>(scope, "staffAppointment", ct, 500))
            .Select(r => r.Value).Where(a => a.Role == StaffAppointmentRole.Priest && a.ParishId == parish && a.IsEffective(now))
            .Select(a => a.AccountId).ToHashSet(StringComparer.Ordinal);
        var people = new Dictionary<string, ParishUser?>(StringComparer.Ordinal);
        var steps = new List<RequestProgressStepDto>();
        foreach (var h in history)
        {
            ParishUser? user = null;
            if (h.ActorAccountId is { } account && !people.TryGetValue(account, out user))
                people[account] = user = await users.FindByIdAsync(account, ct);
            steps.Add(new RequestProgressStepDto
            {
                Action = h.Action, At = h.At, ActorRole = RoleOf(h, item, user, priests),
                ActorName = user is { Active: true } && !string.IsNullOrWhiteSpace(user.DisplayName) ? user.DisplayName.Trim() : null
            });
        }
        return steps;
    }

    private static string RoleOf(RequestHistory h, ParishRequest item, ParishUser? user, HashSet<string> priests)
    {
        if (h.ActorAccountId is null)
            return "Requester"; // a guest's own submission or answer
        if (user?.PlatformOperator == true)
            return "SuperAdmin";
        if (h.ActorAccountId == item.ApplicantAccountId)
            return "Applicant";
        if (priests.Contains(h.ActorAccountId) || h.Action == "clergy-approve")
            return "Priest";
        return "ParishOffice";
    }
}
