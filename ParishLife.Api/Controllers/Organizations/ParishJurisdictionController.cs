// Purpose: exposes private representative proposals and bishop decisions for factual parish jurisdiction.
// Main functions: Propose, Pending, Get, Decide, Move (a super admin moves a placed church) delegate authority, evidence and concurrency checks to ParishJurisdictionService.

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Organizations;

namespace ParishLife.Api.Controllers.Organizations;

[Authorize, ApiController, Route("api/parishes/{parishId:guid}/jurisdiction-proposals")]
public class ParishJurisdictionController(ParishJurisdictionService service) : ControllerBase
{
    [HttpPost]
    public async Task<ActionResult<ParishJurisdictionProposalDto>> Propose(Guid parishId, ProposeParishJurisdictionDto request, CancellationToken ct)
        => Ok(await service.ProposeAsync(Guard.Id(parishId), request, ct));

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<Versioned<ParishJurisdictionProposalDto>>>> Pending(Guid parishId, CancellationToken ct)
        => Ok(await service.PendingAsync(Guard.Id(parishId), ct));

    [HttpGet("{proposalId:guid}")]
    public async Task<ActionResult<Versioned<ParishJurisdictionProposalDto>>> Get(Guid parishId, Guid proposalId, CancellationToken ct)
        => Ok(await service.GetAsync(Guard.Id(parishId), Guard.Id(proposalId), ct));

    [HttpPost("~/api/parishes/{parishId:guid}/jurisdiction/move")]
    public async Task<ActionResult<ParishJurisdictionProposalDto>> Move(Guid parishId, MoveParishJurisdictionDto request, CancellationToken ct)
        => Ok(await service.MoveAsync(Guard.Id(parishId), request, ct));

    [HttpPost("{proposalId:guid}/decision")]
    public async Task<ActionResult<ParishJurisdictionProposalDto>> Decide(Guid parishId, Guid proposalId, DecideParishJurisdictionDto request, CancellationToken ct)
        => Ok(await service.DecideAsync(Guard.Id(parishId), Guard.Id(proposalId), request, ct));
}
