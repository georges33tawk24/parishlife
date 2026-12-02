// Purpose: a person's small profile photo in the parish register (a square JPEG the portal makes at 192 pixels), kept as a data URL.
// Main members: PersonId, Image (data:image/jpeg;base64,…), SetBy and SetAt.

namespace ParishLife.Api.Models;

public class PersonPhoto
{
    public string PersonId { get; set; } = string.Empty;

    public string Image { get; set; } = string.Empty;

    public string SetBy { get; set; } = string.Empty;

    public DateTimeOffset SetAt { get; set; }
}
