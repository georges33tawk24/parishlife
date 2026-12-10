// Purpose: the owner's 2 December 2026 appointment routes over real HTTP with Identity cookies, MFA and CSRF on isolated local storage:
// account search by name (super admin allowed, with or without an archdiocese; any order of words, accents or a leading @; ordinary
// account refused, 2-character minimum), a multipart evidence upload and its private
// download, a bishop proposal with no dates or typed reference, and the bishop-appointment list with the nominee's name.
// Main test: Search_upload_propose_and_list_work_over_http_for_a_super_admin_only. Helpers: Client, SignInAsync, CsrfAsync, ReadAsync, BackendFactory.

using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Interfaces.Repositories.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.IntegrationTests.Support;
using Xunit;

namespace ParishLife.IntegrationTests;

public class AppointmentCandidateHttpTests
{
    [Fact]
    public async Task Search_upload_propose_and_list_work_over_http_for_a_super_admin_only()
    {
        await using var fixture = new LocalBackendFixture();
        await fixture.InitializeAsync();
        var organization = await fixture.OrganizationAsync();
        var version = (await fixture.Services.GetRequiredService<IParishRepository>().GetArchdioceseAsync(organization, default))!.Version;
        await using var factory = new BackendFactory(fixture.DirectoryPath);
        Assert.Equal(fixture.DirectoryPath, factory.Services.GetRequiredService<ParishLife.Api.Configuration.StorageOptions>().LocalPath);
        using var admin = Client(factory);
        using var other = Client(factory);
        await SignInAsync(admin, "colinsleiman");
        await SignInAsync(other, "other@fixture.example");
        var root = $"/api/archdioceses/{organization}";

        var found = await ReadAsync<Page<AppointmentCandidateDto>>(await admin.GetAsync(root + "/appointment-candidates?q=nominee%40&size=5"));
        var nominee = Assert.Single(found.Items);
        Assert.Equal((fixture.Nominee, "n***@fixture.example"), (nominee.AccountId, nominee.MaskedEmail));
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.GetAsync(root + "/appointment-candidates?q=n")).StatusCode);
        Assert.False((await other.GetAsync(root + "/appointment-candidates?q=nominee")).IsSuccessStatusCode);

        // every account, for super admins alone: words in any order, accents and a leading @ ignored (owner, 10 December 2026)
        const string everyone = "/api/administration/account-candidates?size=20&q=";
        foreach (var typed in new[] { "nominee", "@nominee", "NOMINEE@FIXTURE.example", "%20nominee%20", "account%20nominee", "nominee%20%C3%ADsolated" })
            Assert.Contains((await ReadAsync<Page<AppointmentCandidateDto>>(await admin.GetAsync(everyone + typed))).Items, a => a.AccountId == fixture.Nominee);
        Assert.Empty((await ReadAsync<Page<AppointmentCandidateDto>>(await admin.GetAsync(everyone + "nominee%20nobodyatall"))).Items);
        Assert.Equal(HttpStatusCode.Forbidden, (await other.GetAsync(everyone + "nominee")).StatusCode);

        using var form = new MultipartFormDataContent();
        form.Add(new StringContent(Guid.NewGuid().ToString()), "operationId");
        var pdf = new ByteArrayContent(Encoding.ASCII.GetBytes("%PDF-1.4\n% isolated decree\n%%EOF\n"));
        pdf.Headers.ContentType = new MediaTypeHeaderValue("application/pdf");
        form.Add(pdf, "file", "decree.pdf");
        var file = await ReadAsync<AppointmentEvidenceDto>(await admin.PostAsync(root + "/appointment-evidence", form));
        Assert.Equal(("decree.pdf", "application/pdf"), (file.FileName, file.ContentType));
        Assert.StartsWith("%PDF-", await (await admin.GetAsync(root + "/appointment-evidence/" + file.Id)).Content.ReadAsStringAsync());
        Assert.False((await other.GetAsync(root + "/appointment-evidence/" + file.Id)).IsSuccessStatusCode);

        var proposal = await ReadAsync<BishopAppointmentDto>(await admin.PostAsJsonAsync(root + "/bishop-appointments", new
        {
            operationId = Guid.NewGuid(),
            organizationVersion = version,
            accountId = nominee.AccountId,
            startsAt = DateTimeOffset.UtcNow,
            evidenceKind = "Document",
            evidenceFileId = file.Id,
            reason = "Isolated HTTP proposal without typed references"
        }));
        Assert.InRange(proposal.AcceptBy - DateTimeOffset.UtcNow, TimeSpan.FromDays(13.9), TimeSpan.FromDays(14));
        var listed = Assert.Single((await ReadAsync<Page<Versioned<BishopAppointmentDto>>>(await admin.GetAsync(root + "/bishop-appointments"))).Items);
        Assert.Equal((proposal.Id, "Isolated account", AppointmentEvidenceKind.Document), (listed.Value.Id, listed.Value.AccountName, listed.Value.EvidenceKind));
        Assert.False((await other.GetAsync(root + "/bishop-appointments")).IsSuccessStatusCode);
    }

    private static HttpClient Client(WebApplicationFactory<Program> factory) => factory.CreateClient(new WebApplicationFactoryClientOptions
    {
        BaseAddress = new Uri("https://localhost"),
        HandleCookies = true,
        AllowAutoRedirect = false
    });

    private static async Task SignInAsync(HttpClient client, string username)
    {
        await CsrfAsync(client);
        var pending = await ReadAsync<JsonElement>(await client.PostAsJsonAsync("/api/auth/login", new
        {
            username,
            password = "isolated-fixture-long-password"
        }));
        var challenge = pending.GetProperty("challenge");
        await ReadAsync<JsonElement>(await client.PostAsJsonAsync("/api/auth/login/mfa", new
        {
            accountId = challenge.GetProperty("accountId").GetString(),
            challenge = challenge.GetProperty("challenge").GetString(),
            code = RealIdentityWorkflowTests.FixtureCode()
        }));
        await CsrfAsync(client);
    }

    private static async Task CsrfAsync(HttpClient client)
    {
        var token = await ReadAsync<JsonElement>(await client.GetAsync("/api/auth/csrf"));
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", token.GetProperty("token").GetString());
    }

    private static async Task<T> ReadAsync<T>(HttpResponseMessage response)
    {
        Assert.True(response.IsSuccessStatusCode, $"{response.StatusCode}: {await response.Content.ReadAsStringAsync()}");
        return (await response.Content.ReadFromJsonAsync<T>(new JsonSerializerOptions(JsonSerializerDefaults.Web)
        {
            Converters = { new System.Text.Json.Serialization.JsonStringEnumConverter() }
        }))!;
    }

    private class BackendFactory(string directory) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Development");
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Storage:Provider"] = "Local",
                ["Storage:LocalPath"] = directory,
                ["BackgroundJobs:Enabled"] = "false",
                ["APPLICATIONINSIGHTS_CONNECTION_STRING"] = "",
                ["OTEL_EXPORTER_OTLP_ENDPOINT"] = ""
            }));
        }
    }
}
