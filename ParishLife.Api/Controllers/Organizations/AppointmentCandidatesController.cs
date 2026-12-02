// Purpose: lets the archdiocese's bishop, or a super admin, find the account to appoint by typing a name, username or email.
// Main function: Search delegates authority, the 2-character minimum, paging, masking and audit to AppointmentCandidateService.

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Organizations;

namespace ParishLife.Api.Controllers.Organizations;

[Authorize, ApiController, Route("api/archdioceses/{archdioceseId:guid}/appointment-candidates")]
public class AppointmentCandidatesController(AppointmentCandidateService service) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<Page<AppointmentCandidateDto>>> Search(Guid archdioceseId, CancellationToken ct, string? q = null, int size = 10, string? cursor = null)
        => Ok(await service.SearchAsync(Guard.Id(archdioceseId), q, size, cursor, ct));
}
