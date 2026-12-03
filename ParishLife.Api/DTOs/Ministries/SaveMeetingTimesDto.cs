// Purpose: updates the usual meeting times of a draft or active ministry without reopening its approved description. With Schedule, the
// structured days, time, frequency and place are kept and the English and Arabic texts are written from them (the free-text fields are
// then ignored); without it, the older free-text MeetingTimes and its Arabic twin MeetingTimesAr are kept as typed (either may be empty).
// Main members: OperationId, Version, Schedule, MeetingTimes and MeetingTimesAr.

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.Validation;

namespace ParishLife.Api.DTOs.Ministries;

public class SaveMeetingTimesDto
{
    [NotEmptyGuid]
    public Guid OperationId { get; set; }

    [Required]
    [StringLength(1024)]
    public string Version { get; set; } = string.Empty;

    public MeetingScheduleDto? Schedule { get; set; } = null;

    [StringLength(300)]
    public string? MeetingTimes { get; set; }

    [StringLength(300)]
    public string? MeetingTimesAr { get; set; }
}
