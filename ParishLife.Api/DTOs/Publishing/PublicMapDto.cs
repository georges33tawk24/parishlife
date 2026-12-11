// Purpose: tells the public site whether it may offer a Google map of a parish.
// Main members: GoogleMapsKey (the public browser key, or null when no map is configured).

namespace ParishLife.Api.DTOs.Publishing;

public class PublicMapDto
{
    public string? GoogleMapsKey { get; set; } = null;
}
