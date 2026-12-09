// Purpose: sends queued outside deliveries (email, push, WhatsApp) every fifteen seconds when background processing is enabled and a channel
// is configured.
// Main function: RunAsync keeps a private cursor for notices and one for broadcasts (the loop and safe failure logging are ScheduledWorker's).

using ParishLife.Api.Services.Communications;

namespace ParishLife.Api.BackgroundJobs;

internal class DeliveryWorker(IServiceScopeFactory scopes, ILogger<DeliveryWorker> logger, IConfiguration configuration, IHostEnvironment environment)
    : ScheduledWorker(scopes, logger, configuration, environment)
{
    private string? notices, broadcasts;

    protected override TimeSpan Interval => TimeSpan.FromSeconds(15);

    protected override string Work => "Outside delivery";

    protected override async Task RunAsync(IServiceProvider services, CancellationToken ct)
    {
        if (!services.GetRequiredService<DeliveryQueue>().AnyConfigured) return;
        var processor = services.GetRequiredService<DeliveryProcessor>();
        notices = await processor.ProcessNoticesAsync(notices, ct);
        broadcasts = await processor.ProcessBroadcastsAsync(broadcasts, ct);
    }

    protected override void Reset() => notices = broadcasts = null;
}
