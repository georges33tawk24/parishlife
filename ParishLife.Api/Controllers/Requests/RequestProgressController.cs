// Purpose: a request's progress steps with who took each one, for the applicant and the parish office.
// Main functions: List delegates to RequestProgressService.

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParishLife.Api.DTOs.Requests;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Requests;

namespace ParishLife.Api.Controllers.Requests;

[Authorize, ApiController]
public class RequestProgressController(RequestProgressService service) : ControllerBase
{
    [HttpGet("api/parishes/{parishId:guid}/requests/{requestId:guid}/progress")]
    public async Task<ActionResult<IReadOnlyList<RequestProgressStepDto>>> List(Guid parishId, Guid requestId, CancellationToken ct)
        => Ok(await service.ListAsync(Guard.Id(parishId), Guard.Id(requestId), ct));
}
