// Purpose: validates explicitly delegated staff duties and half-open appointment/head intervals without inventing church policy.
// Main functions: ValidateDuties, ValidateDates, DefaultAcceptBy, Overlaps; named capability sets keep administrative and clergy authority distinct.

using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;

namespace ParishLife.Api.Authorization;

public static class StaffAppointmentRules
{
    public static readonly IReadOnlySet<string> ArchdioceseDuties = new HashSet<string>(StringComparer.Ordinal)
    {
        "archdiocese.read", "archdiocese.appointments.read"
    };

    public static readonly IReadOnlySet<string> PriestDuties = new HashSet<string>(StringComparer.Ordinal)
    {
        Permissions.PeopleRead, Permissions.PeopleWrite, Permissions.ReportsRead,
        Permissions.ScheduleRead, Permissions.ScheduleManage, Permissions.SchedulePublish, Permissions.MusicManage,
        Permissions.FacilitiesManage, Permissions.MinistriesManage, Permissions.MinistriesAttendanceRecord, Permissions.MinistriesAttendanceReview, Permissions.MinistriesRsvpPrivateRead, Permissions.MinistriesFormationRecord, Permissions.MinistriesFormationReview, Permissions.MinistriesResourcesManage, Permissions.MinistriesVolunteersManage, Permissions.PublishingManage, Permissions.RequestsManage,
        Permissions.SacramentsRecord, Permissions.DocumentsRelease, Permissions.RegistrationsManage, Permissions.CheckIn,
        Permissions.IncidentsRecord, Permissions.IncidentsManage, Permissions.PeopleMedicalManage
    };

    public static void ValidateDuties(StaffAppointmentRole role, string[]? allows, string[]? denies)
    {
        var permitted = role == StaffAppointmentRole.ArchdioceseAdmin ? ArchdioceseDuties : PriestDuties;
        if (allows is null || denies is null || allows.Length + denies.Length > 64
            || allows.Any(value => value is null || !permitted.Contains(value))
            || denies.Any(value => value is null || !(permitted.Contains(value) || role == StaffAppointmentRole.Priest && value == Permissions.ClergyApprove))
            || allows.Distinct(StringComparer.Ordinal).Count() != allows.Length || denies.Distinct(StringComparer.Ordinal).Count() != denies.Length)
            throw new DomainException("invalid_staff_duties", "Use distinct supported duties for this exact role and scope.");
    }

    public static void ValidateDates(DateTimeOffset start, DateTimeOffset? end, DateTimeOffset acceptBy, DateTimeOffset? review, DateTimeOffset now)
    {
        Guard.Utc(start);
        Guard.Utc(acceptBy);
        if (acceptBy <= now || end is { } last && (Guard.Utc(last) <= start || last <= acceptBy)
            || review is { } due && (Guard.Utc(due) <= start || end is { } until && due >= until))
            throw new DomainException("invalid_appointment_dates", "Use a future acceptance deadline, a valid effective period, and an optional review date within that period.");
    }

    // With no acceptance deadline given (owner, 2 December 2026: the form no longer asks), the nominee has 14 days to answer,
    // or half the time left when the appointment ends sooner, so the deadline always falls before the end.
    public static readonly TimeSpan DefaultAnswerWindow = TimeSpan.FromDays(14);

    public static DateTimeOffset DefaultAcceptBy(DateTimeOffset now, DateTimeOffset? end)
        => end is { } last && last > now && last - now <= DefaultAnswerWindow ? now + (last - now) / 2 : now + DefaultAnswerWindow;

    public static bool Overlaps(DateTimeOffset firstStart, DateTimeOffset? firstEnd, DateTimeOffset secondStart, DateTimeOffset? secondEnd)
        => (secondEnd is null || firstStart < secondEnd) && (firstEnd is null || secondStart < firstEnd);
}
