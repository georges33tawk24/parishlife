// Purpose: verifies the request limits (owner decision, 11 December 2026): 600 a minute for each signed-in session, 200 for each address
// for everyone else, and that only a genuine, current, full sign-in gets the higher one (isolated temporary storage, one client address).
// Main tests: A_signed_in_session_has_its_own_larger_budget; Only_a_current_full_sign_in_counts_as_signed_in.

using System.Net;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using ParishLife.Api.Authorization;
using ParishLife.IntegrationTests.Support;
using Xunit;

namespace ParishLife.IntegrationTests;

public sealed class RequestLimitsTests
{
    [Fact]
    public async Task A_signed_in_session_has_its_own_larger_budget()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        await using var factory = new LocalApiFactory(f.DirectoryPath);
        using var signedIn = factory.Client();
        await AuthHttp.LoginAsync(signedIn, "other@fixture.example");

        // A visitor on the same connection is still refused within the 200 budget, and so is one with a made-up sign-in cookie.
        using var visitor = factory.Client();
        Assert.InRange(await AcceptedAsync(visitor, 201), 150, 200);
        using var forged = factory.Client();
        forged.DefaultRequestHeaders.Add("Cookie", "__Host-ParishLife=made-up-value");
        Assert.Equal(HttpStatusCode.TooManyRequests, (await forged.GetAsync("/api/auth/csrf")).StatusCode);

        // The signed-in person is not: well past 200, up to 600, then told how long to wait.
        Assert.Equal(HttpStatusCode.OK, (await signedIn.GetAsync("/api/auth/me")).StatusCode);
        Assert.InRange(await AcceptedAsync(signedIn, 601), 590, 600);
        var refused = await signedIn.GetAsync("/api/auth/csrf");
        Assert.Equal(HttpStatusCode.TooManyRequests, refused.StatusCode);
        Assert.True(refused.Headers.RetryAfter?.Delta is { TotalSeconds: >= 1 and <= 60 });
    }

    [Fact]
    public async Task Only_a_current_full_sign_in_counts_as_signed_in()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        await using var factory = new LocalApiFactory(f.DirectoryPath);
        using var _ = factory.Client();
        var options = factory.Services.GetRequiredService<IOptionsMonitor<CookieAuthenticationOptions>>().Get(IdentityConstants.ApplicationScheme);

        string? SessionFor(string method, TimeSpan left)
        {
            var ticket = new AuthenticationTicket(
                new ClaimsPrincipal(new ClaimsIdentity([new("sid", "session-one"), new("amr", method)], "fixture")),
                new AuthenticationProperties { ExpiresUtc = DateTimeOffset.UtcNow + left }, IdentityConstants.ApplicationScheme);
            var context = new DefaultHttpContext { RequestServices = factory.Services };
            context.Request.Headers.Cookie = $"{options.Cookie.Name}={options.TicketDataFormat.Protect(ticket)}";
            return RequestLimits.SessionId(context);
        }

        Assert.Equal("session-one", SessionFor("mfa", TimeSpan.FromHours(1)));
        Assert.Null(SessionFor("recovery", TimeSpan.FromHours(1)));
        Assert.Null(SessionFor("mfa", TimeSpan.FromHours(-1)));
        Assert.Null(RequestLimits.SessionId(new DefaultHttpContext { RequestServices = factory.Services }));
    }

    // How many of these requests the limiter let through, one after another, until it refuses one.
    private static async Task<int> AcceptedAsync(HttpClient client, int attempts)
    {
        for (var i = 0; i < attempts; i++)
            if ((await client.GetAsync("/api/auth/csrf")).StatusCode == HttpStatusCode.TooManyRequests)
                return i;
        return attempts;
    }
}
