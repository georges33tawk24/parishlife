// Purpose: finds accounts by name, username or email for the people who appoint in an archdiocese (its seated bishop, or a ParishLife
// super admin; owner, 2 December 2026: "appointments must not need references"). Nobody else can search: the same authority
// check as issuing an appointment runs first, with MFA, and recovery sessions are refused there.
// Only active, verified, unsuspended accounts are listed, never the caller; at least 2 characters, at most 20 per page; the email is
// masked. Each search leaves one audit row (who, which archdiocese, when; never the search text).
// Main function: SearchAsync; helpers Mask and Matches.

using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Identity;
using ParishLife.Api.Interfaces.Repositories.Administration;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Interfaces.Services.Common;
using ParishLife.Api.Interfaces.Services.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;

namespace ParishLife.Api.Services.Organizations;

public class AppointmentCandidateService(IArchdioceseAuthority bishops, IPlatformDirectory directory, IRecordTransactions records,
    ICurrentActor actor, TimeProvider clock)
{
    internal const int MaximumPage = 20;

    public async Task<Page<AppointmentCandidateDto>> SearchAsync(string archdioceseId, string? q, int size, string? cursor, CancellationToken ct)
    {
        await bishops.RequireBishopAsync(archdioceseId, ct);
        var text = (q ?? string.Empty).Trim();
        if (text.Length < 2 || text.Length > 200)
            throw new DomainException("invalid_input", "Type at least 2 and at most 200 characters of a name, username or email.");
        var take = Math.Clamp(size, 1, MaximumPage);
        var skip = 0;
        if (!string.IsNullOrEmpty(cursor) && (!int.TryParse(cursor, out skip) || skip < 0 || skip > 10_000))
            throw new DomainException("invalid_input", "Use the continuation token the previous page returned.");
        var rows = (await directory.AccountsAsync(ct)).Select(r => r.Value)
            .Where(u => !string.IsNullOrEmpty(u.Id) && u.Id != actor.AccountId && u.Active && !u.Suspended && AccountVerification.IsVerified(u))
            .Where(u => Matches(u, text))
            .OrderBy(u => string.IsNullOrWhiteSpace(u.DisplayName) ? u.UserName : u.DisplayName, StringComparer.CurrentCultureIgnoreCase)
            .ThenBy(u => u.Id, StringComparer.Ordinal)
            .Skip(skip).Take(take + 1).ToList();
        var op = new Operation { Id = Guid.NewGuid().ToString("N"), ActorId = actor.AccountId, Fingerprint = "appointment-candidate-search", At = clock.GetUtcNow() };
        await records.CommitAsync(new RecordScope { Area = RecordArea.Platform, OwnerId = "appointment-candidate-reads:" + actor.AccountId }, op,
            "appointment.candidates.read", archdioceseId, [], new CommandResult { Id = op.Id, Status = "Read" }, ct);
        return new Page<AppointmentCandidateDto>
        {
            Items = rows.Take(take).Select(u => new AppointmentCandidateDto
            {
                AccountId = u.Id,
                UserName = u.UserName ?? string.Empty,
                DisplayName = u.DisplayName,
                MaskedEmail = Mask(u.Email)
            }).ToArray(),
            ContinuationToken = rows.Count > take ? (skip + take).ToString(System.Globalization.CultureInfo.InvariantCulture) : null
        };
    }

    private static bool Matches(ParishUser user, string text)
        => Has(user.DisplayName, text) || Has(user.UserName, text) || Has(user.Email, text);

    private static bool Has(string? value, string text) => value?.Contains(text, StringComparison.CurrentCultureIgnoreCase) == true;

    internal static string? Mask(string? email)
    {
        if (string.IsNullOrWhiteSpace(email)) return null;
        var at = email.IndexOf('@');
        return at <= 0 ? "***" : email[0] + "***" + email[at..];
    }
}
