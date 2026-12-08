// Purpose: emails a staff appointment invitation link through Resend, in English and Arabic (owner, 8 December 2026). When email is not
// configured nothing is sent and the inviter shares the link shown on screen instead.
// Main members: SendAsync and Message (subject, text and HTML; the link is the only secret and is never logged).

using System.Net;
using ParishLife.Api.Interfaces.Services.Organizations;
using ParishLife.Api.Services.Communications;

namespace ParishLife.Api.Services.Organizations;

public class ResendStaffInviteDelivery(ResendEmailSender sender) : IStaffInviteDelivery
{
    public Task<bool> SendAsync(string email, string name, string roleAndPlace, string link, DateTimeOffset expiresAt, CancellationToken ct)
    {
        if (!sender.Configured)
            return Task.FromResult(false);
        var (subject, text, html) = Message(name, roleAndPlace, link, expiresAt);
        return sender.SendAsync(email, subject, text, html, ct);
    }

    internal static (string Subject, string Text, string Html) Message(string name, string roleAndPlace, string link, DateTimeOffset expiresAt)
    {
        var day = expiresAt.UtcDateTime.ToString("d MMMM yyyy", System.Globalization.CultureInfo.InvariantCulture);
        const string subject = "You are invited to serve on ParishLife · دعوة للخدمة على ParishLife";
        var en = $"Dear {name}, you are invited as {roleAndPlace}. Open the link below, create your ParishLife account with this email address "
            + "and your own password, then accept the invitation in My account. Accepting needs the authenticator (two-step sign-in).";
        var expiresEn = $"The link is private and works until {day}. If you were not expecting it, ignore this email.";
        var ar = $"عزيزنا {name}، أنت مدعوّ بصفة {roleAndPlace}. افتح الرابط أدناه وأنشئ حسابك في ParishLife بهذا البريد وبكلمة مرورك الخاصة، "
            + "ثم اقبل الدعوة في حسابي. يتطلّب القبول تفعيل المصادِق.";
        var expiresAr = $"الرابط خاص ويعمل حتى {day}. إذا لم تكن تتوقّعه، تجاهل هذه الرسالة.";
        var text = $"{en}\n\n{link}\n\n{expiresEn}\n\n{ar}\n\n{link}\n\n{expiresAr}\n\nParishLife · https://parish-life.org";
        var href = WebUtility.HtmlEncode(link);
        var html = $"""
            <div style="font-family:Arial,sans-serif;color:#1C2433;max-width:560px">
              <p>{WebUtility.HtmlEncode(en)}</p>
              <p><a href="{href}" style="display:inline-block;padding:10px 18px;background:#2F5D50;color:#fff;border-radius:8px;text-decoration:none">Open the invitation</a></p>
              <p style="color:#4A5568">{WebUtility.HtmlEncode(expiresEn)}</p>
              <hr style="border:none;border-top:1px solid #E2DCD0">
              <div dir="rtl" lang="ar">
                <p>{WebUtility.HtmlEncode(ar)}</p>
                <p><a href="{href}" style="display:inline-block;padding:10px 18px;background:#2F5D50;color:#fff;border-radius:8px;text-decoration:none">افتح الدعوة</a></p>
                <p style="color:#4A5568">{WebUtility.HtmlEncode(expiresAr)}</p>
              </div>
              <p style="color:#4A5568">ParishLife · <a href="https://parish-life.org">parish-life.org</a></p>
            </div>
            """;
        return (subject, text, html);
    }
}
