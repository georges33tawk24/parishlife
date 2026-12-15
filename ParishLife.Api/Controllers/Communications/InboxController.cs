// Purpose: exposes the caller's in-app notifications and preferences, and parish inbox conversations, over HTTP.
// Main functions: Notifications, SetNotificationState, Preferences, SavePreferences, Start, Conversations, Messages, Post, PostVoice, Voice, PostAttachment, Attachment, Archive, Delete (super admins only)
// and source-specific notice outcomes.

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParishLife.Api.DTOs.Communications;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Communications;

namespace ParishLife.Api.Controllers.Communications;

[Authorize, ApiController]
public class InboxController(NotificationService notifications, InboxService inbox) : ControllerBase
{
    [HttpGet("api/notifications")]
    public async Task<ActionResult<Page<NotificationDto>>> Notifications(CancellationToken ct, string? status = null, int size = 25, string? cursor = null)
        => Ok(await notifications.ListAsync(status, size, cursor, ct));

    [HttpPost("api/notifications/{notificationId:guid}/state")]
    public async Task<ActionResult<NotificationDto>> SetNotificationState(Guid notificationId, NotificationStateDto request, CancellationToken ct)
        => Ok(await notifications.SetStateAsync(Guard.Id(notificationId), request, ct));

    [HttpGet("api/notifications/preferences")]
    public async Task<ActionResult<NotificationPreferencesDto>> Preferences(CancellationToken ct)
        => Ok(await notifications.PreferencesAsync(ct));

    [HttpPut("api/notifications/preferences")]
    public async Task<ActionResult<NotificationPreferencesDto>> SavePreferences(NotificationPreferencesDto request, CancellationToken ct)
        => Ok(await notifications.SavePreferencesAsync(request, ct));

    [HttpPost("api/parishes/{parishId:guid}/inbox")]
    public async Task<ActionResult<ConversationDto>> Start(Guid parishId, StartConversationDto request, CancellationToken ct)
        => Ok(await inbox.StartAsync(Guard.Id(parishId), request, ct));

    [HttpGet("api/parishes/{parishId:guid}/inbox")]
    public async Task<ActionResult<IReadOnlyList<ConversationDto>>> Conversations(Guid parishId, CancellationToken ct)
        => Ok(await inbox.ListAsync(Guard.Id(parishId), ct));

    [HttpGet("api/parishes/{parishId:guid}/inbox/{conversationId:guid}")]
    public async Task<ActionResult<IReadOnlyList<InboxMessageDto>>> Messages(Guid parishId, Guid conversationId, CancellationToken ct)
        => Ok(await inbox.MessagesAsync(Guard.Id(parishId), Guard.Id(conversationId), ct));

    [HttpGet("api/parishes/{parishId:guid}/inbox/{conversationId:guid}/notification-outcome")]
    public async Task<ActionResult<NotificationOutcomeDto>> NotificationOutcome(Guid parishId, Guid conversationId, CancellationToken ct)
        => Ok(await inbox.NotificationOutcomeAsync(Guard.Id(parishId), Guard.Id(conversationId), ct));

    [HttpGet("api/parishes/{parishId:guid}/inbox/{conversationId:guid}/messages/{messageId:guid}/notification-outcome")]
    public async Task<ActionResult<NotificationOutcomeDto>> MessageNotificationOutcome(Guid parishId, Guid conversationId, Guid messageId, CancellationToken ct)
        => Ok(await inbox.MessageNotificationOutcomeAsync(Guard.Id(parishId), Guard.Id(conversationId), Guard.Id(messageId), ct));

    [HttpPost("api/parishes/{parishId:guid}/inbox/{conversationId:guid}/messages")]
    public async Task<ActionResult<InboxMessageDto>> Post(Guid parishId, Guid conversationId, PostInboxMessageDto request, CancellationToken ct)
        => Ok(await inbox.PostAsync(Guard.Id(parishId), Guard.Id(conversationId), request, ct));

    [HttpPost("api/parishes/{parishId:guid}/inbox/{conversationId:guid}/voice"), RequestSizeLimit(InboxService.MaximumVoiceBytes + 64 * 1024)]
    public async Task<ActionResult<InboxMessageDto>> PostVoice(Guid parishId, Guid conversationId, [FromForm] Guid operationId, [FromForm] int seconds, IFormFile file, CancellationToken ct)
    {
        if (file.Length > InboxService.MaximumVoiceBytes)
            throw new DomainException("invalid_file", "A voice message must be between 1 byte and 5 MB.");
        using var buffer = new MemoryStream();
        await file.CopyToAsync(buffer, ct);
        return Ok(await inbox.PostVoiceAsync(Guard.Id(parishId), Guard.Id(conversationId), operationId, buffer.ToArray(), seconds, ct));
    }

    [HttpGet("api/parishes/{parishId:guid}/inbox/{conversationId:guid}/messages/{messageId:guid}/voice")]
    public async Task<IActionResult> Voice(Guid parishId, Guid conversationId, Guid messageId, CancellationToken ct)
    {
        var (content, type) = await inbox.VoiceAsync(Guard.Id(parishId), Guard.Id(conversationId), Guard.Id(messageId), ct);
        return File(content, type, enableRangeProcessing: true);
    }

    // A photo, video or document (25 MB at most), with an optional caption.
    [HttpPost("api/parishes/{parishId:guid}/inbox/{conversationId:guid}/attachments"), RequestSizeLimit(InboxService.MaximumAttachmentBytes + 64 * 1024)]
    public async Task<ActionResult<InboxMessageDto>> PostAttachment(Guid parishId, Guid conversationId, [FromForm] Guid operationId, [FromForm] string? caption,
        IFormFile file, CancellationToken ct)
    {
        if (file.Length > InboxService.MaximumAttachmentBytes)
            throw new DomainException("invalid_file", "A file must be between 1 byte and 25 MB.");
        using var buffer = new MemoryStream();
        await file.CopyToAsync(buffer, ct);
        return Ok(await inbox.PostAttachmentAsync(Guard.Id(parishId), Guard.Id(conversationId), operationId, buffer.ToArray(), file.FileName, caption, ct));
    }

    // Photos and videos are shown in the chat; documents are only ever downloaded (never opened on this site).
    [HttpGet("api/parishes/{parishId:guid}/inbox/{conversationId:guid}/messages/{messageId:guid}/attachment")]
    public async Task<IActionResult> Attachment(Guid parishId, Guid conversationId, Guid messageId, CancellationToken ct)
    {
        var (content, type, kind, name) = await inbox.AttachmentAsync(Guard.Id(parishId), Guard.Id(conversationId), Guard.Id(messageId), ct);
        return kind == "File" ? File(content, "application/octet-stream", name) : File(content, type, enableRangeProcessing: true);
    }

    [HttpPost("api/parishes/{parishId:guid}/inbox/{conversationId:guid}/archive")]
    public async Task<ActionResult<ConversationDto>> Archive(Guid parishId, Guid conversationId, CancellationToken ct, bool archived = true)
        => Ok(await inbox.ArchiveAsync(Guard.Id(parishId), Guard.Id(conversationId), archived, ct));

    // Super admins only (checked in InboxService, not just by a hidden button): the chat is hidden from everyone and kept in storage.
    [HttpPost("api/parishes/{parishId:guid}/inbox/{conversationId:guid}/delete")]
    public async Task<ActionResult<CommandResult>> Delete(Guid parishId, Guid conversationId, DeleteConversationDto request, CancellationToken ct)
        => Ok(await inbox.DeleteAsync(Guard.Id(parishId), Guard.Id(conversationId), request, ct));
}
