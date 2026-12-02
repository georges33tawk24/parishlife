// Purpose: the network candidates one side of a call found since it last sent some (trickle ICE), at most 20 at a time.
// Main members: Candidates.

using System.ComponentModel.DataAnnotations;

namespace ParishLife.Api.DTOs.Communications;

public class CallCandidatesDto
{
    [Required]
    [MinLength(1)]
    [MaxLength(20)]
    public List<CallCandidateDto> Candidates { get; set; } = [];
}
