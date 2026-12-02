// Purpose: handles the ArchdiocesesController HTTP routes through backend services and explicit DTO projections.
// Main functions: Get, Register, Verify, Update (PUT {id}: a super admin corrects the name and place), Remove (POST {id}/remove: a
// super admin deletes an archdiocese that was never verified); each applies authentication and binds validated DTOs.

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Organizations;

namespace ParishLife.Api.Controllers.Organizations;

[Authorize, ApiController, Route("api/archdioceses")]
public sealed class ArchdiocesesController(ParishService service) : ControllerBase
{
    [HttpGet("{organizationId:guid}")]
    public async Task<IActionResult> Get(Guid organizationId, CancellationToken ct)
    {
        var row = await service.GetArchdioceseAsync(Guard.Id(organizationId), ct);
        return Ok(new Versioned<ArchdioceseDto> { Value = ArchdioceseDto.From(row.Value), Version = row.Version });
    }

    [HttpPost]
    public async Task<IActionResult> Register(RegisterArchdioceseDto request, CancellationToken ct) => Ok(ArchdioceseDto.From(await service.RegisterArchdioceseAsync(request, ct)));
    [HttpPut("{organizationId:guid}")]
    public async Task<IActionResult> Update(Guid organizationId, UpdateOrganizationDto request, CancellationToken ct) => Ok(ArchdioceseDto.From(await service.UpdateArchdioceseAsync(Guard.Id(organizationId), request, ct)));
    [HttpPost("{organizationId:guid}/remove")]
    public async Task<IActionResult> Remove(Guid organizationId, RemoveOrganizationDto request, CancellationToken ct)
    {
        await service.RemoveArchdioceseAsync(Guard.Id(organizationId), request, ct);
        return NoContent();
    }

    [HttpPost("{organizationId:guid}/verify")]
    public async Task<IActionResult> Verify(Guid organizationId, VerifyParishDto request, CancellationToken ct) => Ok(ArchdioceseDto.From(await service.VerifyArchdioceseAsync(Guard.Id(organizationId), request, ct)));
}
