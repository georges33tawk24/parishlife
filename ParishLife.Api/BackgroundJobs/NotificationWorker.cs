// Purpose: resumes bounded durable notification work every fifteen seconds when background processing is enabled.
// Main function: RunAsync keeps a private page cursor across runs (the loop and safe failure logging are ScheduledWorker's).

using ParishLife.Api.Services.Communications;

namespace ParishLife.Api.BackgroundJobs;

internal class NotificationWorker(IServiceScopeFactory scopes, ILogger<NotificationWorker> logger,
    IConfiguration configuration, IHostEnvironment environment) : ScheduledWorker(scopes, logger, configuration, environment)
{
    private string? cursor;

    protected override TimeSpan Interval => TimeSpan.FromSeconds(15);

    protected override string Work => "Notification work";

    protected override async Task RunAsync(IServiceProvider services, CancellationToken ct)
        => cursor = await services.GetRequiredService<NotificationProcessor>().ProcessPageAsync(cursor, ct);

    protected override void Reset() => cursor = null;
}
