// Purpose: private appointment evidence files of an archdiocese over HTTP: multipart upload and download, for its bishop or a super admin.
// Main functions: Upload and Download delegate authority, type and size checks and integrity to AppointmentEvidenceService.

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Files;
using ParishLife.Api.Services.Organizations;

namespace ParishLife.Api.Controllers.Organizations;

[Authorize, ApiController, Route("api/archdioceses/{archdioceseId:guid}/appointment-evidence")]
public class AppointmentEvidenceController(AppointmentEvidenceService service) : ControllerBase
{
    [HttpPost, RequestSizeLimit(EvidenceService.MaximumBytes + 64 * 1024)]
    public async Task<ActionResult<AppointmentEvidenceDto>> Upload(Guid archdioceseId, [FromForm] Guid operationId, IFormFile file, CancellationToken ct)
    {
        if (file.Length > EvidenceService.MaximumBytes)
            throw new DomainException("invalid_file", "Files must be between 1 byte and 10 MB.");
        using var buffer = new MemoryStream();
        await file.CopyToAsync(buffer, ct);
        return Ok(await service.UploadAsync(Guard.Id(archdioceseId), operationId, file.FileName, file.ContentType, buffer.ToArray(), ct));
    }

    [HttpGet("{fileId:guid}")]
    public async Task<IActionResult> Download(Guid archdioceseId, Guid fileId, CancellationToken ct)
    {
        var (content, type, name) = await service.DownloadAsync(Guard.Id(archdioceseId), Guard.Id(fileId), ct);
        return File(content, type, name);
    }
}
