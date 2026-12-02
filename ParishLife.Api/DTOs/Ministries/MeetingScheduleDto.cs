// Purpose: a group's usual meeting schedule as the office enters and reads it: one or several days of the week, a 24-hour time, how
// often (Weekly, Biweekly or Monthly) and an optional place.
// Main members: Days, Time, Frequency and Place.

using System.ComponentModel.DataAnnotations;

namespace ParishLife.Api.DTOs.Ministries;

public class MeetingScheduleDto
{
    [Required]
    [MinLength(1)]
    [MaxLength(7)]
    public string[] Days { get; set; } = Array.Empty<string>();

    [Required]
    [RegularExpression("^([01][0-9]|2[0-3]):[0-5][0-9]$")]
    public string Time { get; set; } = string.Empty;

    [RegularExpression("^(Weekly|Biweekly|Monthly)$")]
    public string Frequency { get; set; } = "Weekly";

    [StringLength(200)]
    public string? Place { get; set; } = null;
}
