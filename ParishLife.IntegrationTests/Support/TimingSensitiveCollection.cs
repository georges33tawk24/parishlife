// Purpose: the xUnit collection for tests whose outcome depends on elapsed time or on many steps finishing promptly (the sign-in timing
// comparison, the long check-in and cashier walk-through). xUnit runs a collection with parallelization disabled on its own, after the
// parallel tests, so the CPU load of hundreds of other tests cannot distort their measurements. Their assertions stay unchanged.
// Main members: Name (use it in [Collection(TimingSensitiveCollection.Name)] on a test class).

using Xunit;

namespace ParishLife.IntegrationTests.Support;

[CollectionDefinition(Name, DisableParallelization = true)]
public sealed class TimingSensitiveCollection
{
    public const string Name = "Timing-sensitive tests, run alone";
}
