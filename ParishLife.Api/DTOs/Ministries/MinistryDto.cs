// Purpose: returns authorized ministry setup and lifecycle state without persistence envelopes.
// Main members: Id, ParishId, Name/NameAr, Kind, Purpose/PurposeAr, PublicInformation/PublicInformationAr, MeetingTimes/MeetingTimesAr with MeetingSchedule, ApplicationsOpen, Status, PublicListed, EligibilityPolicyReference, PolicyRevision.

namespace ParishLife.Api.DTOs.Ministries;

public class MinistryDto
{
    public string Id { get; set; } = string.Empty;

    public string ParishId { get; set; } = string.Empty;

    public string Name { get; set; } = string.Empty;

    public string? NameAr { get; set; }

    public string Kind { get; set; } = string.Empty;

    public string Purpose { get; set; } = string.Empty;

    public string? PurposeAr { get; set; }

    public string? PublicInformation { get; set; }

    public string? PublicInformationAr { get; set; }

    public string? MeetingTimes { get; set; }

    public string? MeetingTimesAr { get; set; }

    // The structured schedule MeetingTimes and MeetingTimesAr are written from, for the office's editor; null for older free text.
    public MeetingScheduleDto? MeetingSchedule { get; set; } = null;

    public bool ApplicationsOpen { get; set; }

    public string Status { get; set; } = string.Empty;

    public bool PublicListed { get; set; }

    public string? EligibilityPolicyReference { get; set; }

    public int PolicyRevision { get; set; }
}
