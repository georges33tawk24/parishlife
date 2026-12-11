// Purpose: optional Google map on a parish's public page (owner decision, OWNER-QUESTIONS 24); off until a browser key is configured.
// Main members: BrowserKey (the Maps Embed API key, setting GoogleMaps:BrowserKey in App Service; public by nature, so it is restricted in
// Google Cloud to this site and to the Maps Embed API, and never kept in source) and Enabled (the value looks like a key; a blank or
// mistyped one leaves the plain directions link and never stops the site).

using System.Text.RegularExpressions;

namespace ParishLife.Api.Configuration;

public partial class GoogleMapsOptions
{
    public string? BrowserKey { get; set; }

    public bool Enabled => BrowserKey is not null && KeyShape().IsMatch(BrowserKey.Trim());

    [GeneratedRegex("^[A-Za-z0-9_-]{20,100}$")]
    private static partial Regex KeyShape();
}
