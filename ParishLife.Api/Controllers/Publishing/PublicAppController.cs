// Purpose: serves the public web-app install manifest and the offline-reading/cache-safety policy (X11),
// and whether a Google map can be shown.
// Main functions: Manifest (application/manifest+json, only from operator configuration), OfflinePolicy and Map (never cached, so a key
// that is set or removed takes effect at once).

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using ParishLife.Api.Configuration;
using ParishLife.Api.DTOs.Publishing;
using ParishLife.Api.Middleware;
using ParishLife.Api.Services.Publishing;

namespace ParishLife.Api.Controllers.Publishing;

[AllowAnonymous, ApiController, Route("api/public/app")]
public class PublicAppController(PublicAppService service, IOptionsMonitor<GoogleMapsOptions> maps) : ControllerBase
{
    [HttpGet("manifest"), PublicCache(3600), Produces("application/manifest+json")]
    public ActionResult<WebAppManifestDto> Manifest() => Ok(service.Manifest());

    [HttpGet("offline-policy"), PublicCache(3600)]
    public ActionResult<OfflinePolicyDto> OfflinePolicy() => Ok(service.OfflinePolicy());

    [HttpGet("map")]
    public ActionResult<PublicMapDto> Map()
        => Ok(new PublicMapDto { GoogleMapsKey = maps.CurrentValue is { Enabled: true } options ? options.BrowserKey!.Trim() : null });
}
