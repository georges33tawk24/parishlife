// Purpose: tells the signed-in account which archdioceses named it a calendar delegate or billing representative.
// Main function: Mine delegates to ArchdioceseDutyService.

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Services.Organizations;

namespace ParishLife.Api.Controllers.Organizations;

[Authorize, ApiController, Route("api/me/archdiocese-duties")]
public class ArchdioceseDutiesController(ArchdioceseDutyService service) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<ArchdioceseDutyDto>>> Mine(CancellationToken ct) => Ok(await service.MineAsync(ct));
}
