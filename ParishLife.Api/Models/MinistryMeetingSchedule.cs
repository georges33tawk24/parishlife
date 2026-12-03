// Purpose: when a group usually meets, as structured facts (owner, 2 December 2026): the days of the week, the time, how often and an
// optional place. The English and Arabic texts members read are written from it (MeetingScheduleText), so nobody types them twice.
// Main members: Days (Monday..Sunday, in week order), Time (HH:mm, 24-hour), Frequency (Weekly, Biweekly or Monthly) and Place.

namespace ParishLife.Api.Models;

public class MinistryMeetingSchedule
{
    public string[] Days { get; set; } = Array.Empty<string>();

    public string Time { get; set; } = string.Empty;

    public string Frequency { get; set; } = "Weekly";

    public string? Place { get; set; } = null;
}
