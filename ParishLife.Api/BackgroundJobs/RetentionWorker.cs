// Purpose: runs the retention clean-up (RetentionService) every six hours when background processing is enabled.
// Main function: RunAsync works through read notices page by page (at most 50 pages per run) and the expired site-count days; it logs only
// counts (the loop and safe failure logging are ScheduledWorker's).

using ParishLife.Api.Services.Operations;

namespace ParishLife.Api.BackgroundJobs;

internal class RetentionWorker(IServiceScopeFactory scopes, ILogger<RetentionWorker> logger, IConfiguration configuration, IHostEnvironment environment)
    : ScheduledWorker(scopes, logger, configuration, environment)
{
    private const int PagesPerRun = 50;
    private string? cursor;

    protected override TimeSpan Interval => TimeSpan.FromHours(6);

    protected override string Work => "Retention clean-up";

    protected override async Task RunAsync(IServiceProvider services, CancellationToken ct)
    {
        var retention = services.GetRequiredService<RetentionService>();
        var deleted = 0;
        for (var page = 0; page < PagesPerRun; page++)
        {
            (cursor, var count) = await retention.PurgeNoticesAsync(cursor, ct);
            deleted += count;
            if (cursor is null) break;
        }
        if (deleted > 0)
            Logger.LogInformation("Retention deleted {Count} notices read more than a year ago.", deleted);
        await retention.PurgeSiteCountsAsync(ct);
    }

    protected override void Reset() => cursor = null;
}
