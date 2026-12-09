// Purpose: the shared loop of every background worker, so each worker states only its interval and its work.
// Main functions: Enabled (the shared on/off rule, also used by CapabilityService); ExecuteAsync runs nothing unless BackgroundJobs:Enabled (default: on outside Development), then calls RunAsync with fresh
// scoped services on every tick; a failure calls Reset (to drop page cursors) and logs only the failure type, never documents, recipients,
// credentials or message details; shutdown ends the loop quietly.

namespace ParishLife.Api.BackgroundJobs;

internal abstract class ScheduledWorker(IServiceScopeFactory scopes, ILogger logger, IConfiguration configuration, IHostEnvironment environment)
    : BackgroundService
{
    /// <summary>The logger named after the concrete worker.</summary>
    protected ILogger Logger { get; } = logger;

    /// <summary>The time between runs.</summary>
    protected abstract TimeSpan Interval { get; }

    /// <summary>The work named in the retry warning, for example "Notification work".</summary>
    protected abstract string Work { get; }

    /// <summary>The one BackgroundJobs:Enabled rule: an explicit value wins; when absent, jobs run everywhere except Development.</summary>
    internal static bool Enabled(IConfiguration configuration, IHostEnvironment environment)
        => configuration.GetValue("BackgroundJobs:Enabled", !environment.IsDevelopment());

    /// <summary>Performs one run with services from a fresh scope.</summary>
    protected abstract Task RunAsync(IServiceProvider services, CancellationToken ct);

    /// <summary>Forgets any page cursor after a failed run, so the next run starts again from the beginning.</summary>
    protected virtual void Reset()
    {
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!Enabled(configuration, environment)) return;
        using var timer = new PeriodicTimer(Interval);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await RunAsync(scope.ServiceProvider, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception error)
            {
                Reset();
                Logger.LogWarning("{Work} requires retry. Failure type: {FailureType}", Work, error.GetType().Name);
            }
            try { if (!await timer.WaitForNextTickAsync(stoppingToken)) break; }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
        }
    }
}
