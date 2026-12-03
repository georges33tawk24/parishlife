// Purpose: metadata of one private appointment evidence file (a decree or letter), kept in its archdiocese's partition;
// the content is write-once in the private evidence store and is never served to the nominee or the public.
// Main members: Id, ArchdioceseId, FileName, ContentType, Size, Sha256, StoragePath, UploadedBy and UploadedAt.

namespace ParishLife.Api.Models;

public class AppointmentEvidenceFile
{
    public string Id { get; set; } = string.Empty;

    public string ArchdioceseId { get; set; } = string.Empty;

    public string FileName { get; set; } = string.Empty;

    public string ContentType { get; set; } = string.Empty;

    public long Size { get; set; }

    public string Sha256 { get; set; } = string.Empty;

    public string StoragePath { get; set; } = string.Empty;

    public string UploadedBy { get; set; } = string.Empty;

    public DateTimeOffset UploadedAt { get; set; }
}
