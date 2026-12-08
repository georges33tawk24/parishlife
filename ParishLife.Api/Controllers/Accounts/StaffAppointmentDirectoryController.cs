// Purpose: lets verified accounts discover their own staff invitations without searching another person's appointments.
// Main functions: List returns a bounded safe DTO page; it does not confer authority or activate appointments. Claim attaches an
// invitation sent to this account's confirmed email before it existed (owner, 8 December 2026); the person then answers it as usual.

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Organizations;

namespace ParishLife.Api.Controllers.Accounts;

[Authorize, ApiController, Route("api/auth/staff-appointments")]
public class StaffAppointmentDirectoryController(StaffAppointmentService service) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<Page<Versioned<StaffAppointmentDto>>>> List(CancellationToken ct, int size = 25, string? cursor = null)
        => Ok(await service.OwnAsync(size, cursor, ct));

    [HttpPost("claim")]
    public async Task<ActionResult<StaffAppointmentDto>> Claim(ClaimStaffAppointmentDto request, CancellationToken ct)
        => Ok(await service.ClaimAsync(request, ct));
}
