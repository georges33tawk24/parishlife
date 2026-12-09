// Purpose: a settable IHostEnvironment for tests that build the API's services without a host (shared by both test projects).
// Main members: EnvironmentName (empty unless set), ApplicationName, ContentRootPath, ContentRootFileProvider (none).

using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;

namespace ParishLife.Tests.Support;

public sealed class TestHostEnvironment : IHostEnvironment
{
    public string EnvironmentName { get; set; } = string.Empty;

    public string ApplicationName { get; set; } = "ParishLife.Api";

    public string ContentRootPath { get; set; } = AppContext.BaseDirectory;

    public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
}
