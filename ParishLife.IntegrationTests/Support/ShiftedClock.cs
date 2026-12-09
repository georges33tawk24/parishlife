// Purpose: the real clock moved by a settable offset, for tests that let time pass (token and delivery expiry).
// Main members: Offset, GetUtcNow.

namespace ParishLife.IntegrationTests.Support;

internal sealed class ShiftedClock : TimeProvider
{
    public TimeSpan Offset { get; set; } = TimeSpan.Zero;

    public override DateTimeOffset GetUtcNow() => base.GetUtcNow() + Offset;
}
