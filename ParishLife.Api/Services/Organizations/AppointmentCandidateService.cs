// Purpose: finds accounts by name, username or email for the people who appoint in an archdiocese (its seated bishop, or a ParishLife
// super admin; owner, 2 December 2026: "appointments must not need references"). Nobody else can search: the same authority
// check as issuing an appointment runs first, with MFA, and recovery sessions are refused there.
// A super admin may also search every account outside an archdiocese (owner, 10 December 2026: office access, parish control and clergy
// titles asked for an exact username, which is the email for everyone who signed up themselves, so a typed name found nobody).
// Only active, verified, unsuspended accounts are listed, never the caller; at least 2 characters, at most 20 per page. Every typed word
// must be found in the name, username or email, in any order, whatever the accents; a leading @ is ignored. The email is masked, and so is
// a username that is the email, except for a super admin, who sees usernames in full. Each search leaves one audit row (who, where, when;
// never the search text).
// Main functions: SearchAsync (an archdiocese) and SearchAllAsync (super admins); helpers FindAsync, Mask and Rank.

using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Identity;
using ParishLife.Api.Interfaces.Repositories.Administration;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Interfaces.Services.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.People;

namespace ParishLife.Api.Services.Organizations;

public class AppointmentCandidateService(IArchdioceseAuthority bishops, IPlatformAccess platform, IPlatformDirectory directory, IRecordTransactions records,
    ICurrentActor actor, TimeProvider clock)
{
    internal const int MaximumPage = 20;

    public async Task<Page<AppointmentCandidateDto>> SearchAsync(string archdioceseId, string? q, int size, string? cursor, CancellationToken ct)
    {
        await bishops.RequireBishopAsync(archdioceseId, ct);
        return await FindAsync(archdioceseId, q, size, cursor, ct);
    }

    public async Task<Page<AppointmentCandidateDto>> SearchAllAsync(string? q, int size, string? cursor, CancellationToken ct)
    {
        await platform.RequireOperatorAsync(ct);
        return await FindAsync("platform", q, size, cursor, ct);
    }

    private async Task<Page<AppointmentCandidateDto>> FindAsync(string where, string? q, int size, string? cursor, CancellationToken ct)
    {
        var text = (q ?? string.Empty).Trim().TrimStart('@');
        if (text.Length < 2 || text.Length > 200)
            throw new DomainException("invalid_input", "Type at least 2 and at most 200 characters of a name, username or email.");
        var take = Math.Clamp(size, 1, MaximumPage);
        var skip = 0;
        if (!string.IsNullOrEmpty(cursor) && (!int.TryParse(cursor, out skip) || skip < 0 || skip > 10_000))
            throw new DomainException("invalid_input", "Use the continuation token the previous page returned.");
        var words = PeopleDirectoryService.Normalize(text).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        var fullUserName = await platform.IsOperatorAsync(ct);
        var rows = (await directory.AccountsAsync(ct)).Select(r => r.Value)
            .Where(u => !string.IsNullOrEmpty(u.Id) && u.Id != actor.AccountId && u.Active && !u.Suspended && AccountVerification.IsVerified(u))
            .Where(u => Rank(u, words) > 0)
            .OrderBy(u => Rank(u, words)).ThenBy(u => string.IsNullOrWhiteSpace(u.DisplayName) ? u.UserName : u.DisplayName, StringComparer.CurrentCultureIgnoreCase)
            .ThenBy(u => u.Id, StringComparer.Ordinal)
            .Skip(skip).Take(take + 1).ToList();
        var op = new Operation { Id = Guid.NewGuid().ToString("N"), ActorId = actor.AccountId, Fingerprint = "appointment-candidate-search", At = clock.GetUtcNow() };
        await records.CommitAsync(new RecordScope { Area = RecordArea.Platform, OwnerId = "appointment-candidate-reads:" + actor.AccountId }, op,
            "appointment.candidates.read", where, [], new CommandResult { Id = op.Id, Status = "Read" }, ct);
        return new Page<AppointmentCandidateDto>
        {
            Items = rows.Take(take).Select(u => new AppointmentCandidateDto
            {
                AccountId = u.Id,
                UserName = (fullUserName || u.UserName?.Contains('@') != true ? u.UserName : Mask(u.UserName)) ?? string.Empty,
                DisplayName = u.DisplayName,
                MaskedEmail = Mask(u.Email)
            }).ToArray(),
            ContinuationToken = rows.Count > take ? (skip + take).ToString(System.Globalization.CultureInfo.InvariantCulture) : null
        };
    }

    // 1: every word starts a word of the name; 2: every word is somewhere in the name, username or email; 0: no match.
    private static int Rank(ParishUser user, string[] words)
    {
        if (words.Length == 0) return 0;
        var name = PeopleDirectoryService.Normalize(user.DisplayName ?? string.Empty).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        if (words.All(word => name.Any(part => part.StartsWith(word, StringComparison.Ordinal)))) return 1;
        var all = PeopleDirectoryService.Normalize(user.DisplayName + " " + user.UserName + " " + user.Email);
        return words.All(word => all.Contains(word, StringComparison.Ordinal)) ? 2 : 0;
    }

    internal static string? Mask(string? email)
    {
        if (string.IsNullOrWhiteSpace(email)) return null;
        var at = email.IndexOf('@');
        return at <= 0 ? "***" : email[0] + "***" + email[at..];
    }
}
