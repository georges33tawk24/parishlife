// Purpose: runs due report schedules each minute when background processing is enabled.
// Main function: RunAsync keeps a private page cursor across runs (the loop and safe failure logging are ScheduledWorker's).

using ParishLife.Api.Services.Reporting;

namespace ParishLife.Api.BackgroundJobs;

internal class ReportScheduleWorker(IServiceScopeFactory scopes, ILogger<ReportScheduleWorker> logger,
    IConfiguration configuration, IHostEnvironment environment) : ScheduledWorker(scopes, logger, configuration, environment)
{
    private string? cursor;

    protected override TimeSpan Interval => TimeSpan.FromMinutes(1);

    protected override string Work => "Scheduled report work";

    protected override async Task RunAsync(IServiceProvider services, CancellationToken ct)
        => cursor = await services.GetRequiredService<ReportScheduleProcessor>().ProcessPageAsync(cursor, ct);

    protected override void Reset() => cursor = null;
}
