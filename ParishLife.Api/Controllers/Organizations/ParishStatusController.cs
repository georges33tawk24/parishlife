// Purpose: exposes the jurisdiction bishop's parish suspension, reinstatement and closure, and the owner's office coverage view, over HTTP.
// Main functions: Current (GET status: the parish and its version for the bishop or a super admin), Change, History and
// NotificationOutcome delegate to ParishStatusService; OfficeCoverage delegates to OfficeCoverageService.

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParishLife.Api.DTOs.Communications;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Organizations;

namespace ParishLife.Api.Controllers.Organizations;

[Authorize, ApiController, Route("api/parishes/{parishId:guid}")]
public class ParishStatusController(ParishStatusService service, OfficeCoverageService coverage) : ControllerBase
{
    [HttpGet("status")]
    public async Task<ActionResult<Versioned<ParishDto>>> Current(Guid parishId, CancellationToken ct)
    {
        var row = await service.CurrentAsync(Guard.Id(parishId), ct);
        return Ok(new Versioned<ParishDto> { Value = ParishDto.From(row.Value), Version = row.Version });
    }

    [HttpPost("status")]
    public async Task<ActionResult<ParishStatusChangeDto>> Change(Guid parishId, ParishStatusActionDto request, CancellationToken ct)
        => Ok(await service.ChangeAsync(Guard.Id(parishId), request, ct));

    [HttpGet("status/history")]
    public async Task<ActionResult<IReadOnlyList<ParishStatusChangeDto>>> History(Guid parishId, CancellationToken ct)
        => Ok(await service.HistoryAsync(Guard.Id(parishId), ct));

    [HttpGet("status/history/{changeId:guid}/notification-outcome")]
    public async Task<ActionResult<NotificationOutcomeDto>> NotificationOutcome(Guid parishId, Guid changeId, CancellationToken ct)
        => Ok(await service.NotificationOutcomeAsync(Guard.Id(parishId), Guard.Id(changeId), ct));

    [HttpGet("office/coverage")]
    public async Task<ActionResult<OfficeCoverageDto>> OfficeCoverage(Guid parishId, CancellationToken ct)
        => Ok(await coverage.CoverageAsync(Guard.Id(parishId), ct));
}
