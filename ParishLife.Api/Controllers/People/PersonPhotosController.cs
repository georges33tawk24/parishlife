// Purpose: person profile photos over HTTP: set, remove, and read the photos of up to 100 people at once.
// Main functions: Save, Remove and Read delegate to PersonPhotoService.

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParishLife.Api.DTOs.People;
using ParishLife.Api.Models;
using ParishLife.Api.Services.People;

namespace ParishLife.Api.Controllers.People;

[Authorize, ApiController, Route("api/parishes/{parishId:guid}/people")]
public class PersonPhotosController(PersonPhotoService photos) : ControllerBase
{
    [HttpPost("{personId:guid}/photo"), RequestSizeLimit(200 * 1024)]
    public async Task<IActionResult> Save(Guid parishId, Guid personId, SavePersonPhotoDto request, CancellationToken ct)
    {
        await photos.SaveAsync(Guard.Id(parishId), Guard.Id(personId), request, ct);
        return NoContent();
    }

    [HttpPost("{personId:guid}/photo/remove")]
    public async Task<IActionResult> Remove(Guid parishId, Guid personId, RemovePersonPhotoDto request, CancellationToken ct)
    {
        await photos.RemoveAsync(Guard.Id(parishId), Guard.Id(personId), request, ct);
        return NoContent();
    }

    // ids: up to 100 person ids separated by commas; answers { personId: dataUrl } for those that have a photo.
    [HttpGet("photos")]
    public async Task<ActionResult<IReadOnlyDictionary<string, string>>> Read(Guid parishId, CancellationToken ct, string ids = "")
    {
        var people = ids.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(id => Guid.TryParse(id, out var g) ? Guard.Id(g) : throw new DomainException("invalid_id", "A nonempty UUID is required.")).ToArray();
        return Ok(await photos.ReadAsync(Guard.Id(parishId), people, ct));
    }
}
