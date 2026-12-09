// Purpose: marks a test that talks to the live Cosmos test database; it is skipped unless PARISHLIFE_LIVE_COSMOS_DATABASE is set, so ordinary
// test runs never touch the network.
// Main member: the constructor sets Skip with how to opt in.

using System.Runtime.CompilerServices;
using Xunit;

namespace ParishLife.IntegrationTests.Live;

public sealed class LiveCosmosFactAttribute : FactAttribute
{
    public LiveCosmosFactAttribute([CallerFilePath] string? sourceFilePath = null, [CallerLineNumber] int sourceLineNumber = -1)
        : base(sourceFilePath, sourceLineNumber)
    {
        if (string.IsNullOrEmpty(LiveCosmos.Requested))
            Skip = $"Live Cosmos test: set {LiveCosmos.DatabaseVariable}={LiveCosmos.TestDatabase} and sign in with az login to run it.";
    }
}
