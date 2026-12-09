// Purpose: resumes bounded pages of durable reservation work every fifteen seconds when background processing is enabled.
// Main function: RunAsync passes this worker's claim id and keeps a private continuation across runs (the loop is ScheduledWorker's).

using ParishLife.Api.Services.Scheduling;

namespace ParishLife.Api.BackgroundJobs;

internal class ReservationWorker(IServiceScopeFactory scopes, ILogger<ReservationWorker> logger,
    IConfiguration configuration, IHostEnvironment environment) : ScheduledWorker(scopes, logger, configuration, environment)
{
    private readonly string worker = Guid.NewGuid().ToString("N");
    private string? cursor;

    protected override TimeSpan Interval => TimeSpan.FromSeconds(15);

    protected override string Work => "Reservation work";

    protected override async Task RunAsync(IServiceProvider services, CancellationToken ct)
        => cursor = await services.GetRequiredService<ReservationProcessor>().ProcessPageAsync(worker, cursor, ct);

    protected override void Reset() => cursor = null;
}
