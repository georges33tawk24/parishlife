// Purpose: verifies the platform capability report (W06) states what this deployment really has.
// Main tests: delivery, payment and signature integrations are reported unavailable and local storage is named as such; scheduled jobs
// are reported by the same BackgroundJobs:Enabled rule the workers follow.

using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using ParishLife.Api.Configuration;
using ParishLife.Api.Services.Operations;
using ParishLife.IntegrationTests.Support;
using ParishLife.Tests.Support;
using Xunit;

namespace ParishLife.IntegrationTests;

public class CapabilityTests
{
    [Fact]
    public async Task Capabilities_never_claim_integrations_that_are_not_configured()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var list = f.Services.GetRequiredService<CapabilityService>().List().ToDictionary(c => c.Name);
        Assert.All(new[] { "Email delivery", "SMS delivery", "Online payments", "Electronic signatures", "Retention and deletion" }, n => Assert.False(list[n].Available));
        Assert.Equal("Local development folder.", list["Private file storage"].Behaviour);
    }
    [Theory]
    [InlineData("Production", null, true)]
    [InlineData("Development", null, false)]
    [InlineData("Production", "false", false)]
    [InlineData("Development", "true", true)]
    public void Scheduled_jobs_are_reported_by_the_rule_the_workers_follow(string environment, string? setting, bool expected)
    {
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["BackgroundJobs:Enabled"] = setting }).Build();
        var capabilities = new CapabilityService(configuration, new TestHostEnvironment { EnvironmentName = environment }, new StorageOptions());
        Assert.Equal(expected, capabilities.List().Single(c => c.Name == "Scheduled jobs").Available);
    }
}
