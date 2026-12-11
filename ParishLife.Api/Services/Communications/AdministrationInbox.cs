// Purpose: the place where super admins write to each other as themselves (owner, 11 December 2026), separate from every church: the inbox
// routes are the parish ones with this reserved id, which no parish can be registered under.
// Main members: Id and Kind (the kind of every conversation there). InboxService lets in only a current super admin who takes part.

namespace ParishLife.Api.Services.Communications;

public static class AdministrationInbox
{
    // The portal knows it too (ADMIN_INBOX in frontend/src/portal/model/modules/communications.js).
    public const string Id = "ad000000000040008000000000000001";

    public const string Kind = "Administration";
}
