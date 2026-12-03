// Purpose: the music library's folders and albums over HTTP: list, create, rename, delete, and put a song in folders.
// Main functions: List, Create, Rename, Remove and SetForMusic delegate rules to MusicFolderService.

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParishLife.Api.DTOs.Scheduling;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Scheduling;

namespace ParishLife.Api.Controllers.Scheduling;

[Authorize, ApiController, Route("api/parishes/{parishId:guid}")]
public class MusicFoldersController(MusicFolderService folders) : ControllerBase
{
    [HttpGet("music-folders")]
    public async Task<ActionResult<IReadOnlyList<MusicFolderDto>>> List(Guid parishId, CancellationToken ct)
        => Ok(await folders.ListAsync(Guard.Id(parishId), ct));

    [HttpPost("music-folders")]
    public async Task<ActionResult<MusicFolderDto>> Create(Guid parishId, SaveMusicFolderDto request, CancellationToken ct)
        => Ok(await folders.CreateAsync(Guard.Id(parishId), request, ct));

    [HttpPut("music-folders/{folderId:guid}")]
    public async Task<ActionResult<MusicFolderDto>> Rename(Guid parishId, Guid folderId, SaveMusicFolderDto request, CancellationToken ct)
        => Ok(await folders.RenameAsync(Guard.Id(parishId), Guard.Id(folderId), request, ct));

    [HttpPost("music-folders/{folderId:guid}/remove")]
    public async Task<IActionResult> Remove(Guid parishId, Guid folderId, RemoveMusicFolderDto request, CancellationToken ct)
    {
        await folders.RemoveAsync(Guard.Id(parishId), Guard.Id(folderId), request, ct);
        return NoContent();
    }

    [HttpPut("music/{musicId:guid}/folders")]
    public async Task<ActionResult<string[]>> SetForMusic(Guid parishId, Guid musicId, SetMusicFoldersDto request, CancellationToken ct)
        => Ok(await folders.SetForMusicAsync(Guard.Id(parishId), Guard.Id(musicId), request, ct));
}
