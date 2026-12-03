// Purpose: writes a group's structured meeting schedule as the English and Arabic sentences members and the office read, so the Arabic
// is never typed separately (owner, 2 December 2026). Times stay in 24-hour Western digits in both languages, as elsewhere in the portal.
// Main functions: Normalize (checks and orders the days), English and ArabicText.

using ParishLife.Api.Models;

namespace ParishLife.Api.Services.Ministries;

public static class MeetingScheduleText
{
    private static readonly string[] Week = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

    // The day after "every" in Arabic has no article (كل أحد); after "يوم" it has one (يوم الأحد).
    private static readonly Dictionary<string, (string Bare, string Named)> Arabic = new(StringComparer.Ordinal)
    {
        ["Monday"] = ("اثنين", "الاثنين"), ["Tuesday"] = ("ثلاثاء", "الثلاثاء"), ["Wednesday"] = ("أربعاء", "الأربعاء"),
        ["Thursday"] = ("خميس", "الخميس"), ["Friday"] = ("جمعة", "الجمعة"), ["Saturday"] = ("سبت", "السبت"), ["Sunday"] = ("أحد", "الأحد")
    };

    // Known day names only, each once, in week order; at least one.
    public static string[] Normalize(IEnumerable<string> days)
    {
        var wanted = days.Select(d => d?.Trim() ?? string.Empty).ToArray();
        var unknown = wanted.FirstOrDefault(d => !Week.Contains(d, StringComparer.Ordinal));
        if (unknown is not null)
            throw new DomainException("invalid_input", "Choose meeting days from Monday to Sunday.");
        var ordered = Week.Where(d => wanted.Contains(d, StringComparer.Ordinal)).ToArray();
        return ordered.Length == 0 ? throw new DomainException("invalid_input", "Choose at least one meeting day.") : ordered;
    }

    public static string English(MinistryMeetingSchedule s)
    {
        var days = Join(s.Days, ", ", " and ");
        var when = s.Frequency switch
        {
            "Biweekly" => $"Every other week on {days} at {s.Time}",
            "Monthly" => $"Once a month on {days} at {s.Time}",
            _ => $"Every {days} at {s.Time}"
        };
        return string.IsNullOrWhiteSpace(s.Place) ? when : when + " · " + s.Place.Trim();
    }

    public static string ArabicText(MinistryMeetingSchedule s)
    {
        var named = Join(s.Days.Select(d => Arabic[d].Named).ToArray(), "، ", " و");
        var when = s.Frequency switch
        {
            "Biweekly" => $"مرة كل أسبوعين يوم {named}، الساعة {s.Time}",
            "Monthly" => $"مرة في الشهر يوم {named}، الساعة {s.Time}",
            _ => $"كل {Join(s.Days.Select(d => Arabic[d].Bare).ToArray(), "، ", " و")}، الساعة {s.Time}"
        };
        return string.IsNullOrWhiteSpace(s.Place) ? when : when + " · " + s.Place.Trim();
    }

    // "A", "A and B", "A, B and C" (Arabic: "أ وب", "أ، ب وج").
    private static string Join(string[] items, string comma, string and)
        => items.Length <= 1 ? string.Join("", items) : string.Join(comma, items[..^1]) + and + items[^1];
}
