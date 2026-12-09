// Purpose: claims durable paid-coverage work every fifteen seconds and retries safely when background processing is enabled.
// Main function: RunAsync hands this worker's claim id to CoverageActivationProcessor (the loop is ScheduledWorker's).

using ParishLife.Api.Services.Billing;

namespace ParishLife.Api.BackgroundJobs;

internal sealed class BillingActivationWorker(IServiceScopeFactory scopes, ILogger<BillingActivationWorker> logger,
    IConfiguration configuration, IHostEnvironment environment) : ScheduledWorker(scopes, logger, configuration, environment)
{
    private readonly string worker = Guid.NewGuid().ToString("N");

    protected override TimeSpan Interval => TimeSpan.FromSeconds(15);

    protected override string Work => "Billing activation";

    protected override Task RunAsync(IServiceProvider services, CancellationToken ct)
        => services.GetRequiredService<CoverageActivationProcessor>().ProcessAsync(worker, ct);
}
