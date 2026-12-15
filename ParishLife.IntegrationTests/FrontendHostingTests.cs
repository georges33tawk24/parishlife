// Purpose: verifies the opt-in single-origin hosting of the built frontend (UseParishLifeFrontend) against isolated temporary directories.
// Main tests: Pages_are_served_with_caching_and_a_hashed_script_policy (a web root with index.html; form posts may redirect to the
// sign-in providers), The_google_map_frame_is_allowed_and_the_key_is_only_a_valid_one (keyless or with a key, only Google's map frames) and
// Without_a_web_root_the_api_serves_no_pages (the API-only deployment is unchanged).

using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using ParishLife.Api.Configuration;
using ParishLife.Api.DTOs.Publishing;
using ParishLife.IntegrationTests.Support;
using Xunit;

namespace ParishLife.IntegrationTests;

public sealed class FrontendHostingTests
{
    private const string Script = "(() => { document.documentElement.lang = 'en'; })();";

    [Fact]
    public async Task Pages_are_served_with_caching_and_a_hashed_script_policy()
    {
        var data = Path.Combine(Path.GetTempPath(), "ParishLife-Hosting-" + Guid.NewGuid().ToString("N"));
        var web = Path.Combine(Path.GetTempPath(), "ParishLife-Web-" + Guid.NewGuid().ToString("N"));
        try
        {
            Directory.CreateDirectory(Path.Combine(web, "assets", "app"));
            await File.WriteAllTextAsync(Path.Combine(web, "index.html"), $"<!doctype html><html><head><script>{Script}</script><script type=\"module\" src=\"/assets/app/portal-abc.js\"></script></head><body></body></html>");
            await File.WriteAllTextAsync(Path.Combine(web, "assets", "app", "portal-abc.js"), "export {};");
            await File.WriteAllTextAsync(Path.Combine(web, "public.html"), "<!doctype html><html><body>public-home</body></html>");
            await using var factory = new LocalApiFactory(data).WithWebHostBuilder(builder => builder.UseSetting(WebHostDefaults.WebRootKey, web));
            using var client = factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new("https://localhost") });

            var page = await client.GetAsync("/");
            Assert.Equal(HttpStatusCode.OK, page.StatusCode);
            Assert.Equal("text/html", page.Content.Headers.ContentType?.MediaType);
            // The site root is the public home page; the portal stays at /index.html.
            Assert.Contains("public-home", await page.Content.ReadAsStringAsync(), StringComparison.Ordinal);
            Assert.Contains("portal-abc.js", await (await client.GetAsync("/index.html")).Content.ReadAsStringAsync(), StringComparison.Ordinal);
            Assert.Equal("no-cache", page.Headers.CacheControl?.ToString());
            var policy = string.Join(";", page.Headers.GetValues("Content-Security-Policy"));
            var hash = "'sha256-" + Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(Script))) + "'";
            Assert.Contains("default-src 'self'", policy, StringComparison.Ordinal);
            Assert.Contains(hash, policy, StringComparison.Ordinal);
            Assert.Contains("frame-ancestors 'none'", policy, StringComparison.Ordinal);
            // The provider sign-in form post is answered with a redirect to the provider, which form-action also governs.
            Assert.Contains("form-action 'self' https://accounts.google.com https://login.live.com https://login.microsoftonline.com", policy, StringComparison.Ordinal);
            Assert.DoesNotContain("'unsafe-inline' https://challenges", policy, StringComparison.Ordinal);
            Assert.DoesNotContain("script-src 'self' 'unsafe-inline'", policy, StringComparison.Ordinal);

            var asset = await client.GetAsync("/assets/app/portal-abc.js");
            Assert.Equal(HttpStatusCode.OK, asset.StatusCode);
            Assert.True(asset.Headers.CacheControl?.Public);
            Assert.Equal(TimeSpan.FromDays(365), asset.Headers.CacheControl?.MaxAge);
            Assert.Contains("immutable", string.Join(",", asset.Headers.GetValues("Cache-Control")), StringComparison.Ordinal);
            Assert.False(asset.Headers.Contains("Content-Security-Policy"));

            var api = await client.GetAsync("/api/auth/csrf");
            Assert.Equal(HttpStatusCode.OK, api.StatusCode);
            Assert.False(api.Headers.Contains("Content-Security-Policy"));
            Assert.True(api.Headers.CacheControl?.NoStore);
        }
        finally
        {
            foreach (var directory in new[] { data, web })
                if (Directory.Exists(directory))
                    Directory.Delete(directory, true);
        }
    }

    [Theory]
    [InlineData(null, false)]
    [InlineData("", false)]
    [InlineData("not a key", false)]
    [InlineData("isolated-map-key-0123456789", true)]
    public async Task The_google_map_frame_is_allowed_and_the_key_is_only_a_valid_one(string? key, bool on)
    {
        var data = Path.Combine(Path.GetTempPath(), "ParishLife-Hosting-" + Guid.NewGuid().ToString("N"));
        var web = Path.Combine(Path.GetTempPath(), "ParishLife-Web-" + Guid.NewGuid().ToString("N"));
        try
        {
            Directory.CreateDirectory(web);
            await File.WriteAllTextAsync(Path.Combine(web, "index.html"), "<!doctype html><html><body></body></html>");
            await using var local = new LocalApiFactory(data);
            await using var factory = local.WithWebHostBuilder(builder =>
            {
                builder.UseSetting(WebHostDefaults.WebRootKey, web);
                if (key is not null)
                    builder.UseSetting("GoogleMaps:BrowserKey", key);
            });
            using var client = factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new("https://localhost") });
            Assert.Equal(data, factory.Services.GetRequiredService<StorageOptions>().LocalPath);

            var map = await client.GetAsync("/api/public/app/map");
            Assert.Equal(HttpStatusCode.OK, map.StatusCode);
            Assert.True(map.Headers.CacheControl?.NoStore);
            Assert.Equal(on ? key : null, (await map.Content.ReadFromJsonAsync<PublicMapDto>())!.GoogleMapsKey);

            var policy = string.Join(";", (await client.GetAsync("/index.html")).Headers.GetValues("Content-Security-Policy"));
            var frames = policy.Split(';').Single(part => part.Trim().StartsWith("frame-src", StringComparison.Ordinal)).Trim();
            // The keyless map (/maps, redirected by Google to /maps/embed) is offered with or without a key.
            Assert.Equal("frame-src https://challenges.cloudflare.com https://www.google.com/maps https://www.google.com/maps/embed/", frames);
            Assert.DoesNotContain("maps.googleapis.com", policy, StringComparison.OrdinalIgnoreCase); // a frame, never Google's script
        }
        finally
        {
            foreach (var directory in new[] { data, web })
                if (Directory.Exists(directory))
                    Directory.Delete(directory, true);
        }
    }

    [Fact]
    public async Task Without_a_web_root_the_api_serves_no_pages()
    {
        var data = Path.Combine(Path.GetTempPath(), "ParishLife-Hosting-" + Guid.NewGuid().ToString("N"));
        try
        {
            await using var factory = new LocalApiFactory(data);
            using var client = factory.Client();
            Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/index.html")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/health/live")).StatusCode);
        }
        finally
        {
            if (Directory.Exists(data))
                Directory.Delete(data, true);
        }
    }
}
