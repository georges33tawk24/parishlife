// Purpose: the metadata of one uploaded appointment evidence file, returned after upload; the content is read separately.
// Main members: Id, FileName, ContentType, Size and UploadedAt.

namespace ParishLife.Api.DTOs.Organizations;

public class AppointmentEvidenceDto
{
    public string Id { get; set; } = string.Empty;

    public string FileName { get; set; } = string.Empty;

    public string ContentType { get; set; } = string.Empty;

    public long Size { get; set; }

    public DateTimeOffset UploadedAt { get; set; }
}
