// Purpose: how many requests a minute the site accepts (owner decision, 11 December 2026): 600 for each signed-in session, so several people
// behind one parish office's connection do not use up each other's requests; 200 for each address for everyone else.
// Main function: Partition picks the limiter for a request. SessionId reads the signed sign-in cookie without a database read, because this
// runs before authentication, so a refused request stays cheap. The cookie grants nothing here but its own separate count: authentication
// still checks the stored session, and a revoked session can exhaust only its own count, never its owner's newer sign-in.
// A restricted recovery session, or a forged or expired cookie, counts as a visitor. The strict sign-in limit (20 a minute) is separate.

using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;

namespace ParishLife.Api.Authorization;

public static class RequestLimits
{
    public const int SignedInPerMinute = 600;
    public const int VisitorPerMinute = 200;

    public static RateLimitPartition<string> Partition(HttpContext context)
        => SessionId(context) is { } session
            ? PerMinute("session:" + session, SignedInPerMinute)
            : PerMinute("address:" + (context.Connection.RemoteIpAddress?.ToString() ?? "unknown"), VisitorPerMinute);

    public static RateLimitPartition<string> PerMinute(string key, int permits)
        => RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = permits,
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0,
            AutoReplenishment = true
        });

    public static string? SessionId(HttpContext context)
    {
        var options = context.RequestServices.GetRequiredService<IOptionsMonitor<CookieAuthenticationOptions>>().Get(IdentityConstants.ApplicationScheme);
        var cookie = options.CookieManager.GetRequestCookie(context, options.Cookie.Name!);
        var ticket = string.IsNullOrEmpty(cookie) ? null : options.TicketDataFormat.Unprotect(cookie);
        if (ticket is null || ticket.Principal.HasClaim("amr", "recovery")
            || !(ticket.Properties.ExpiresUtc > (options.TimeProvider ?? TimeProvider.System).GetUtcNow()))
            return null;
        return ticket.Principal.FindFirst("sid")?.Value;
    }
}
