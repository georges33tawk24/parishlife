// Purpose: selects the acting account for in-process fixtures (shared by the integration and end-to-end fixtures, linked into both).
// Main functions: Select (an authenticated principal, with the MFA claim unless told otherwise), SelectAppointment (adds the acting
// appointment header).

using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;

namespace ParishLife.Tests.Support;

internal static class FixtureActor
{
    public static void Select(IServiceProvider services, string accountId, string scheme, bool mfa = true)
    {
        var claims = new List<Claim> { new(ClaimTypes.NameIdentifier, accountId) };
        if (mfa)
            claims.Add(new Claim("amr", "mfa"));
        services.GetRequiredService<IHttpContextAccessor>().HttpContext = new DefaultHttpContext
        {
            RequestServices = services,
            User = new ClaimsPrincipal(new ClaimsIdentity(claims, scheme))
        };
    }

    public static void SelectAppointment(IServiceProvider services, string accountId, string appointmentId, string scheme)
    {
        Select(services, accountId, scheme);
        services.GetRequiredService<IHttpContextAccessor>().HttpContext!.Request.Headers["X-ParishLife-Appointment"] = appointmentId;
    }
}
