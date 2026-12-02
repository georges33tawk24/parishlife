// Purpose: HTTP endpoints for parishes workflows; delegates work to backend services.
// Main functions: Register, Get, HandOverControl (POST {id}/control), Verify, Grant, Revoke, Propose, Decide, PendingAssociations, Association,
// EndAssociation, Setup (GET {id}/setup: the green/red setup checklist), Update (PUT {id}: a super admin corrects the details),
// Remove (POST {id}/remove: a super admin deletes a registration that was never verified).

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Organizations;

namespace ParishLife.Api.Controllers.Organizations;

[Authorize, ApiController, Route("api/parishes")]
public sealed class ParishesController(ParishService service, ParishControlService control, ParishSetupService setup) : ControllerBase
{
    [HttpPost]
    public async Task<IActionResult> Register(RegisterParishDto request, CancellationToken ct) => Ok(ParishDto.From(await service.RegisterAsync(request, ct)));
    [HttpGet("{parishId:guid}")]
    public async Task<IActionResult> Get(Guid parishId, CancellationToken ct)
    {
        var row = await service.GetAsync(Guard.Id(parishId), ct);
        var dto = ParishDto.From(row.Value);
        dto.JurisdictionArchdioceseName = await service.ArchdioceseNameAsync(row.Value.JurisdictionArchdioceseId, ct);
        return Ok(new Versioned<ParishDto> { Value = dto, Version = row.Version });
    }

    [HttpPut("{parishId:guid}")]
    public async Task<IActionResult> Update(Guid parishId, UpdateOrganizationDto request, CancellationToken ct) => Ok(ParishDto.From(await service.UpdateAsync(Guard.Id(parishId), request, ct)));
    [HttpPost("{parishId:guid}/remove")]
    public async Task<IActionResult> Remove(Guid parishId, RemoveOrganizationDto request, CancellationToken ct)
    {
        await service.RemoveAsync(Guard.Id(parishId), request, ct);
        return NoContent();
    }

    [HttpPost("{parishId:guid}/control")]
    public async Task<ActionResult<ParishDto>> HandOverControl(Guid parishId, HandOverParishControlDto request, CancellationToken ct)
        => Ok(await control.HandOverAsync(Guard.Id(parishId), request, ct));

    [HttpPost("{parishId:guid}/verify")]
    public async Task<IActionResult> Verify(Guid parishId, VerifyParishDto request, CancellationToken ct) => Ok(ParishDto.From(await service.VerifyAsync(Guard.Id(parishId), request, ct)));
    [HttpPut("{parishId:guid}/grants")]
    public async Task<IActionResult> Grant(Guid parishId, GrantAccessDto request, CancellationToken ct)
    {
        await service.GrantAsync(Guard.Id(parishId), request, ct);
        return NoContent();
    }

    [HttpPost("{parishId:guid}/grants/revoke")]
    public async Task<IActionResult> Revoke(Guid parishId, RevokeAccessDto request, CancellationToken ct)
    {
        await service.RevokeAsync(Guard.Id(parishId), request, ct);
        return NoContent();
    }

    [HttpPost("{parishId:guid}/association-requests")]
    public async Task<IActionResult> Propose(Guid parishId, AssociationProposalDto request, CancellationToken ct) => Ok(AssociationDto.From(await service.ProposeAssociationAsync(Guard.Id(parishId), request, ct)));
    [HttpPost("{parishId:guid}/association-requests/{requestId:guid}/decision")]
    public async Task<IActionResult> Decide(Guid parishId, Guid requestId, AssociationDecisionDto request, CancellationToken ct) => Ok(AssociationDto.From(await service.DecideAssociationAsync(Guard.Id(parishId), Guard.Id(requestId), request, ct)));
    // how far the church's setup has come, for the green/red checklist (its managers and super admins)
    [HttpGet("{parishId:guid}/setup")]
    public async Task<ActionResult<ParishSetupDto>> Setup(Guid parishId, CancellationToken ct) => Ok(await setup.GetAsync(Guard.Id(parishId), ct));
    [HttpGet("{parishId:guid}/association-requests")]
    public async Task<IActionResult> PendingAssociations(Guid parishId, CancellationToken ct)
        => Ok((await service.PendingAssociationsAsync(Guard.Id(parishId), ct)).Select(AssociationDto.From));
    [HttpGet("{parishId:guid}/association-requests/{requestId:guid}")]
    public async Task<IActionResult> Association(Guid parishId, Guid requestId, CancellationToken ct)
    {
        var row = await service.GetAssociationAsync(Guard.Id(parishId), Guard.Id(requestId), ct);
        return Ok(new Versioned<AssociationDto> { Value = AssociationDto.From(row.Value), Version = row.Version });
    }
    [HttpPost("{parishId:guid}/association/end")]
    public async Task<IActionResult> EndAssociation(Guid parishId, EndAssociationDto request, CancellationToken ct) => Ok(ParishDto.From(await service.EndAssociationAsync(Guard.Id(parishId), request, ct)));
}
