// Purpose: a parish's video and voice call switches over HTTP: read and changed by the parish's settings managers, and read for one chat
// by its participants (the chat's call buttons follow them).
// Main functions: Get, Set and ForConversation delegate to ParishCallSettingsService.

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParishLife.Api.DTOs.Communications;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Communications;

namespace ParishLife.Api.Controllers.Communications;

[Authorize, ApiController]
public class ParishCallSettingsController(ParishCallSettingsService service) : ControllerBase
{
    [HttpGet("api/parishes/{parishId:guid}/call-settings")]
    public async Task<ActionResult<Versioned<ParishCallSettingsDto>>> Get(Guid parishId, CancellationToken ct)
        => Ok(await service.GetAsync(Guard.Id(parishId), ct));

    [HttpPut("api/parishes/{parishId:guid}/call-settings")]
    public async Task<ActionResult<Versioned<ParishCallSettingsDto>>> Set(Guid parishId, SetParishCallSettingsDto request, CancellationToken ct)
        => Ok(await service.SetAsync(Guard.Id(parishId), request, ct));

    [HttpGet("api/parishes/{parishId:guid}/inbox/{conversationId:guid}/call-settings")]
    public async Task<ActionResult<ParishCallSettingsDto>> ForConversation(Guid parishId, Guid conversationId, CancellationToken ct)
        => Ok(await service.ForConversationAsync(Guard.Id(parishId), Guard.Id(conversationId), ct));
}
