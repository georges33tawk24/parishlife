// Purpose: a photo, video or document attached to one inbox message (owner, 29 November 2026: "+ in chat to add videos, files,
// images"): where its bytes are stored privately (encrypted) and what they are.
// Main members: StoragePath, Kind (Image, Video or File), ContentType (detected from the bytes), FileName (as sent, for downloads),
// Size and Sha256 (of the file before encryption).

namespace ParishLife.Api.Models;

public class InboxAttachment
{
    public string StoragePath { get; set; } = string.Empty;

    public string Kind { get; set; } = string.Empty;

    public string ContentType { get; set; } = string.Empty;

    public string FileName { get; set; } = string.Empty;

    public long Size { get; set; }

    public string Sha256 { get; set; } = string.Empty;
}
