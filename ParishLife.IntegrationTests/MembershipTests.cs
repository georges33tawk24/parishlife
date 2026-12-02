// Purpose: verifies parish following, membership requests (A09/A10) and member profile corrections (A12) through real local services and storage.
// Main tests: follow/primary/unfollow preferences; one waiting request, return with an applicant-visible reason, duplicate-safe linking,
// stale decisions and create-person; evidence rules, field-by-field review applied atomically to the Person, and withdraw limits;
// single-use, replaceable, expiring person invitations (A11) whose conflicting claims go to office review; only a current super admin
// decides their own membership request.

using Microsoft.Extensions.DependencyInjection;
using ParishLife.Api.DTOs.People;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Communications;
using ParishLife.Api.Services.Ministries;
using ParishLife.Api.Services.People;
using ParishLife.IntegrationTests.Support;
using Xunit;

namespace ParishLife.IntegrationTests;

public class MembershipTests
{
    private sealed record Setup(LocalBackendFixture F, StaffAppointmentScenario Staff, string Appointment)
    {
        public MembershipService Service => F.Services.GetRequiredService<MembershipService>();
        public string Parish => Staff.Parish;
        public void Office() => F.AsAppointment(F.Other, Appointment);
    }

    [Fact]
    public async Task Following_and_primary_parish_are_personal_preferences()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        var member = await f.CreateVerifiedMemberAsync();
        f.As(member);
        Assert.Equal("invalid_membership_state", (await Assert.ThrowsAsync<DomainException>(() => x.Service.SetPrimaryAsync(x.Parish, default))).Code);
        var followed = Assert.Single(await x.Service.FollowAsync(x.Parish, default));
        Assert.Equal(("Following", false), (followed.Relationship, followed.Primary));
        Assert.Single(await x.Service.FollowAsync(x.Parish, default));
        Assert.True(Assert.Single(await x.Service.SetPrimaryAsync(x.Parish, default)).Primary);
        Assert.Empty(await x.Service.UnfollowAsync(x.Parish, default));
        await Assert.ThrowsAsync<DomainException>(() => x.Service.FollowAsync(Guid.NewGuid().ToString(), default));
    }

    [Fact]
    public async Task Membership_requests_are_reviewed_into_a_duplicate_safe_person_link()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        var existing = await PersonAsync(x, "Applicant");
        var member = await f.CreateVerifiedMemberAsync();
        f.As(member);
        var submitted = await x.Service.RequestAsync(x.Parish, Apply("Applicant"), default);
        Assert.Null(submitted.ApplicantAccountId);
        Assert.Equal("Following", Assert.Single(await x.Service.MyParishesAsync(default)).Relationship);
        Assert.Equal("invalid_membership_state", (await Assert.ThrowsAsync<DomainException>(() => x.Service.RequestAsync(x.Parish, Apply("Applicant"), default))).Code);

        x.Office();
        var queued = Assert.Single(await x.Service.QueueAsync(x.Parish, default));
        Assert.Equal(member, queued.Value.ApplicantAccountId);
        Assert.Equal("invalid_input", (await Assert.ThrowsAsync<DomainException>(() => DecideAsync(x, submitted.Id, "return"))).Code);
        var returned = await DecideAsync(x, submitted.Id, "return", reason: "Please add the parish where you were baptized.");
        Assert.Equal("NeedsInformation", returned.Status);
        Assert.Equal("write_conflict", (await Assert.ThrowsAsync<DomainException>(() => x.Service.DecideAsync(x.Parish, submitted.Id, new MembershipDecisionDto
        {
            OperationId = Guid.NewGuid(), Version = queued.Version, Action = "decline", Reason = "Stale"
        }, default))).Code);
        Assert.Equal("invalid_membership_state", (await Assert.ThrowsAsync<DomainException>(() => DecideAsync(x, submitted.Id, "create-person", evidence: "Office identity check"))).Code);
        var linked = await DecideAsync(x, submitted.Id, "link", existing, "Office identity check");
        Assert.Equal(("Linked", existing), (linked.Status, linked.PersonId));

        f.As(member);
        Assert.Equal(2, (await f.Services.GetRequiredService<NotificationService>().ListAsync(null, 25, null, default)).Items.Count(n => n.Topic == "membership.decision"));
        var mine = Assert.Single(await x.Service.OwnRequestsAsync(x.Parish, default));
        Assert.Equal(("Linked", "Please add the parish where you were baptized.", (string?)null), (mine.Status, mine.ApplicantReason, mine.PersonId));
        Assert.Equal("Member", Assert.Single(await x.Service.MyParishesAsync(default)).Relationship);
        Assert.Equal("invalid_membership_state", (await Assert.ThrowsAsync<DomainException>(() => x.Service.RequestAsync(x.Parish, Apply("Applicant"), default))).Code);

        var newcomer = await f.CreateVerifiedMemberAsync();
        f.As(newcomer);
        var second = await x.Service.RequestAsync(x.Parish, Apply("Newcomer"), default);
        x.Office();
        var created = await DecideAsync(x, second.Id, "create-person", evidence: "Office identity check");
        Assert.Equal("Linked", created.Status);
        Assert.NotEqual(existing, created.PersonId);
        f.As(newcomer);
        Assert.Equal("invalid_membership_state", (await Assert.ThrowsAsync<DomainException>(() => x.Service.WithdrawRequestAsync(x.Parish, second.Id, default))).Code);
    }

    [Fact]
    public async Task Profile_corrections_need_evidence_and_are_applied_field_by_field()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        var member = await f.CreateVerifiedMemberAsync();
        f.As(member);
        await Assert.ThrowsAsync<DomainException>(() => x.Service.ProposeCorrectionAsync(x.Parish, Correction(("Contact", "new@fixture.example", null)), default));
        var request = await x.Service.RequestAsync(x.Parish, Apply("Misspeled"), default);
        x.Office();
        var person = (await DecideAsync(x, request.Id, "create-person", evidence: "Office identity check")).PersonId!;

        f.As(member);
        Assert.Equal("invalid_input", (await Assert.ThrowsAsync<DomainException>(() =>
            x.Service.ProposeCorrectionAsync(x.Parish, Correction(("GivenName", "Misspelled", null)), default))).Code);
        var proposed = await x.Service.ProposeCorrectionAsync(x.Parish,
            Correction(("GivenName", "Misspelled", "Baptism certificate seen"), ("Contact", "new@fixture.example", null)), default);
        Assert.Equal("Misspeled", proposed.Fields.Single(c => c.Field == "GivenName").OldValue);
        Assert.Equal("invalid_membership_state", (await Assert.ThrowsAsync<DomainException>(() =>
            x.Service.ProposeCorrectionAsync(x.Parish, Correction(("Contact", "other@fixture.example", null)), default))).Code);

        x.Office();
        var pending = Assert.Single(await x.Service.CorrectionsAsync(x.Parish, false, default));
        Assert.Equal("invalid_input", (await Assert.ThrowsAsync<DomainException>(() =>
            ReviewAsync(x, proposed.Id, pending.Version, ("GivenName", true, null), ("Contact", false, null)))).Code);
        var reviewed = await ReviewAsync(x, proposed.Id, pending.Version, ("GivenName", true, null), ("Contact", false, "Contact changes are made in your account settings."));
        Assert.Equal("Reviewed", reviewed.Status);
        var people = f.Services.GetRequiredService<PeopleService>();
        var stored = await people.GetAsync(x.Parish, person, default);
        Assert.Equal(("Misspelled", (string?)null), (stored.Value.GivenName, stored.Value.Contact));
        Assert.Empty(await x.Service.CorrectionsAsync(x.Parish, false, default));

        f.As(member);
        var mine = Assert.Single(await x.Service.CorrectionsAsync(x.Parish, true, default)).Value;
        Assert.Equal(("Approved", "Declined"), (mine.Fields.Single(c => c.Field == "GivenName").Decision, mine.Fields.Single(c => c.Field == "Contact").Decision));
        Assert.Equal("invalid_membership_state", (await Assert.ThrowsAsync<DomainException>(() => x.Service.WithdrawCorrectionAsync(x.Parish, proposed.Id, default))).Code);
        var again = await x.Service.ProposeCorrectionAsync(x.Parish, Correction(("Contact", "later@fixture.example", null)), default);
        Assert.Equal("Withdrawn", (await x.Service.WithdrawCorrectionAsync(x.Parish, again.Id, default)).Status);
    }

    [Fact]
    public async Task Person_invitations_are_single_use_replaceable_and_conflicts_go_to_review()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        var invitations = f.Services.GetRequiredService<PersonInvitationService>();
        var person = await PersonAsync(x, "Invited");
        var other = await PersonAsync(x, "Other");
        var late = await PersonAsync(x, "Late");
        x.Office();
        var first = await invitations.CreateAsync(x.Parish, person, new CreatePersonInvitationDto { OperationId = Guid.NewGuid() }, default);
        var second = await invitations.CreateAsync(x.Parish, person, new CreatePersonInvitationDto { OperationId = Guid.NewGuid() }, default);
        Assert.Equal("NotSent", second.Delivery);
        Assert.Equal(f.Clock.Now.AddDays(7), second.ExpiresAt);
        var forOther = await invitations.CreateAsync(x.Parish, other, new CreatePersonInvitationDto { OperationId = Guid.NewGuid() }, default);
        var forLate = await invitations.CreateAsync(x.Parish, late, new CreatePersonInvitationDto { OperationId = Guid.NewGuid() }, default);

        var member = await f.CreateVerifiedMemberAsync();
        f.As(member);
        var revoked = await invitations.PreviewAsync(x.Parish, first.Id, first.Token, default);
        Assert.Equal(("Revoked", (string?)null), (revoked.Status, revoked.PersonName));
        await Assert.ThrowsAsync<DomainException>(() => invitations.PreviewAsync(x.Parish, second.Id, first.Token, default));
        Assert.Equal("Invited Isolated", (await invitations.PreviewAsync(x.Parish, second.Id, second.Token, default)).PersonName);
        Assert.Equal("invalid_invitation_state", (await Assert.ThrowsAsync<DomainException>(() => invitations.AcceptAsync(x.Parish, first.Id, first.Token, default))).Code);
        Assert.Equal("Used", (await invitations.AcceptAsync(x.Parish, second.Id, second.Token, default)).Status);
        Assert.Equal("Used", (await invitations.AcceptAsync(x.Parish, second.Id, second.Token, default)).Status);
        Assert.Equal(person, (await f.Services.GetRequiredService<MinistryPersonLinkService>().GetOwnAsync(x.Parish, default)).Value.PersonId);
        Assert.Equal("NeedsReview", (await invitations.AcceptAsync(x.Parish, forOther.Id, forOther.Token, default)).Status);

        x.Office();
        Assert.Equal("invalid_invitation_state", (await Assert.ThrowsAsync<DomainException>(() =>
            invitations.CreateAsync(x.Parish, person, new CreatePersonInvitationDto { OperationId = Guid.NewGuid() }, default))).Code);
        Assert.Equal("NeedsReview", Assert.Single(await invitations.ListAsync(x.Parish, other, default)).Value.Status);
        Assert.Contains((await f.Services.GetRequiredService<NotificationService>().ListAsync(null, 25, null, default)).Items, n => n.Topic == "person.invitation");

        f.Clock.Now = f.Clock.Now.AddDays(8);
        var newcomer = await f.CreateVerifiedMemberAsync();
        f.As(newcomer);
        Assert.Equal("Expired", (await invitations.PreviewAsync(x.Parish, forLate.Id, forLate.Token, default)).Status);
        Assert.Equal("invalid_invitation_state", (await Assert.ThrowsAsync<DomainException>(() => invitations.AcceptAsync(x.Parish, forLate.Id, forLate.Token, default))).Code);
    }

    [Fact]
    public async Task The_controller_invites_a_person_with_a_role_that_applies_when_they_accept()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        var invitations = f.Services.GetRequiredService<PersonInvitationService>();
        var access = f.Services.GetRequiredService<ParishLife.Api.Interfaces.Services.Organizations.IParishAccess>();
        var person = await PersonAsync(x, "Secretary");
        CreatePersonInvitationDto With(params string[] allows) => new() { OperationId = Guid.NewGuid(), Allows = allows };

        // Office staff who are not the controller cannot attach a role; grant administration is never given.
        x.Office();
        Assert.Equal("owner_authority_required", (await Assert.ThrowsAsync<DomainException>(() => invitations.CreateAsync(x.Parish, person, With(Permissions.PeopleRead), default))).Code);
        f.As(f.FirstAdmin);
        Assert.Equal("delegation_forbidden", (await Assert.ThrowsAsync<DomainException>(() => invitations.CreateAsync(x.Parish, person, With(Permissions.AccessManage), default))).Code);
        var issued = await invitations.CreateAsync(x.Parish, person, With(Permissions.PeopleRead, Permissions.PeopleWrite), default);

        // The person signs up with their own account, sees the role in the preview and receives it on accepting.
        var secretary = await f.CreateVerifiedStaffAsync();
        f.As(secretary);
        Assert.Equal(2, (await invitations.PreviewAsync(x.Parish, issued.Id, issued.Token, default)).RoleAllows.Length);
        await Assert.ThrowsAsync<DomainException>(() => access.RequireAsync(x.Parish, Permissions.PeopleWrite, default));
        var accepted = await invitations.AcceptAsync(x.Parish, issued.Id, issued.Token, default);
        Assert.Equal(("Used", true), (accepted.Status, accepted.RoleApplied));
        await access.RequireAsync(x.Parish, Permissions.PeopleWrite, default);
        Assert.Equal(ParishLife.Api.Models.Enums.FailureKind.NotFound, (await Assert.ThrowsAsync<DomainException>(() => access.RequireAsync(x.Parish, Permissions.FinanceRead, default))).Kind);

        // Unlinking the record also removes the office access that invitation gave.
        f.As(f.FirstAdmin);
        await invitations.UnlinkAccountAsync(x.Parish, person, new UnlinkPersonAccountDto { OperationId = Guid.NewGuid(), Reason = "Wrong person" }, default);
        f.As(secretary);
        await Assert.ThrowsAsync<DomainException>(() => access.RequireAsync(x.Parish, Permissions.PeopleWrite, default));
    }

    [Fact]
    public async Task An_invitation_role_is_not_applied_when_its_issuer_lost_control_before_acceptance()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        var invitations = f.Services.GetRequiredService<PersonInvitationService>();
        var person = await PersonAsync(x, "Late");
        f.As(f.FirstAdmin);
        var issued = await invitations.CreateAsync(x.Parish, person, new CreatePersonInvitationDto { OperationId = Guid.NewGuid(), Allows = [Permissions.PeopleWrite] }, default);
        // Control moves to the parish's appointed priest before the person accepts.
        await f.Services.GetRequiredService<ParishLife.Api.Services.Organizations.ParishControlService>().HandOverAsync(x.Parish, new ParishLife.Api.DTOs.Organizations.HandOverParishControlDto
        {
            OperationId = Guid.NewGuid(), Version = (await f.Services.GetRequiredService<ParishLife.Api.Interfaces.Repositories.Organizations.IParishRepository>().GetAsync(x.Parish, default))!.Version,
            Account = "other@fixture.example"
        }, default);

        var invitee = await f.CreateVerifiedStaffAsync();
        f.As(invitee);
        var accepted = await invitations.AcceptAsync(x.Parish, issued.Id, issued.Token, default);
        Assert.Equal(("Used", false), (accepted.Status, accepted.RoleApplied));
        await Assert.ThrowsAsync<DomainException>(() => f.Services.GetRequiredService<ParishLife.Api.Interfaces.Services.Organizations.IParishAccess>().RequireAsync(x.Parish, Permissions.PeopleWrite, default));
    }

    [Fact]
    public async Task The_issuer_cannot_accept_its_own_invitation_and_the_office_can_undo_a_wrong_link()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        var invitations = f.Services.GetRequiredService<PersonInvitationService>();
        var person = await PersonAsync(x, "Elie");
        x.Office();
        var issued = await invitations.CreateAsync(x.Parish, person, new CreatePersonInvitationDto { OperationId = Guid.NewGuid() }, default);

        // The issuer's own signed-in browser opening the link links nothing.
        f.As(f.Other);
        Assert.Equal("issuer_cannot_accept", (await Assert.ThrowsAsync<DomainException>(() => invitations.AcceptAsync(x.Parish, issued.Id, issued.Token, default))).Code);

        // Someone else accepts by mistake; the office unlinks with a reason and invites the right person again.
        var wrong = await f.CreateVerifiedMemberAsync();
        f.As(wrong);
        Assert.Equal("Used", (await invitations.AcceptAsync(x.Parish, issued.Id, issued.Token, default)).Status);
        x.Office();
        Assert.Contains(await invitations.AccountLinksAsync(x.Parish, default), l => l.PersonId == person && l.AccountId == wrong);
        Assert.Equal("Unlinked", (await invitations.UnlinkAccountAsync(x.Parish, person, new UnlinkPersonAccountDto { OperationId = Guid.NewGuid(), Reason = "Accepted by the wrong account" }, default)).Status);
        Assert.Equal("invalid_invitation_state", (await Assert.ThrowsAsync<DomainException>(() =>
            invitations.UnlinkAccountAsync(x.Parish, person, new UnlinkPersonAccountDto { OperationId = Guid.NewGuid(), Reason = "Again" }, default))).Code);
        Assert.DoesNotContain(await invitations.AccountLinksAsync(x.Parish, default), l => l.PersonId == person);
        // Only the office reads the links.
        f.As(wrong);
        await Assert.ThrowsAsync<DomainException>(() => invitations.AccountLinksAsync(x.Parish, default));
        x.Office();
        var again = await invitations.CreateAsync(x.Parish, person, new CreatePersonInvitationDto { OperationId = Guid.NewGuid() }, default);
        f.As(await f.CreateVerifiedMemberAsync());
        Assert.Equal("Used", (await invitations.AcceptAsync(x.Parish, again.Id, again.Token, default)).Status);
    }

    [Fact]
    public async Task Only_a_super_admin_decides_their_own_membership_request()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var x = await CreateAsync(f);
        // An office reviewer cannot decide their own request.
        f.As(f.Other);
        var own = await x.Service.RequestAsync(x.Parish, Apply("Reviewer"), default);
        x.Office();
        Assert.Equal("invalid_membership_state", (await Assert.ThrowsAsync<DomainException>(() =>
            DecideAsync(x, own.Id, "create-person", evidence: "Office identity check"))).Code);

        // A current super admin needs nobody's approval.
        f.As(f.SecondAdmin);
        var mine = await x.Service.RequestAsync(x.Parish, Apply("Operator"), default);
        Assert.Equal("Linked", (await DecideAsync(x, mine.Id, "create-person", evidence: "Office identity check")).Status);
    }

    private static async Task<Setup> CreateAsync(LocalBackendFixture f)
    {
        var staff = await StaffAppointmentScenario.CreateAsync(f);
        await staff.ActivateOfficeAsync(["core", "office"]);
        var appointment = await staff.AcceptAsync(await staff.InviteAsync(f.Other, allows: [Permissions.PeopleRead, Permissions.PeopleWrite]));
        return new Setup(f, staff, appointment.Id);
    }

    private static async Task<string> PersonAsync(Setup x, string name)
    {
        x.Office();
        return (await x.F.Services.GetRequiredService<PeopleService>().CreateAsync(x.Parish, new CreatePersonDto
        {
            OperationId = Guid.NewGuid(), GivenName = name, FamilyName = "Isolated", BirthDate = new DateOnly(1990, 5, 1)
        }, default)).Id;
    }

    private static RequestMembershipDto Apply(string name)
        => new() { OperationId = Guid.NewGuid(), GivenName = name, FamilyName = "Isolated", BirthDate = new DateOnly(1990, 5, 1), Locality = "Isolated town" };

    private static async Task<MembershipRequestDto> DecideAsync(Setup x, string id, string action, string? person = null, string? evidence = null, string? reason = null)
    {
        var row = (await x.Service.QueueAsync(x.Parish, default)).Single(r => r.Value.Id == id);
        return await x.Service.DecideAsync(x.Parish, id, new MembershipDecisionDto
        {
            OperationId = Guid.NewGuid(), Version = row.Version, Action = action, PersonId = person is null ? null : Guid.Parse(person),
            EvidenceReference = evidence, Reason = reason
        }, default);
    }

    private static ProposeProfileCorrectionDto Correction(params (string Field, string Value, string? Evidence)[] fields)
        => new() { OperationId = Guid.NewGuid(), Fields = fields.Select(c => new ProfileCorrectionFieldDto { Field = c.Field, NewValue = c.Value, Evidence = c.Evidence }).ToArray() };

    private static Task<ProfileCorrectionDto> ReviewAsync(Setup x, string id, string version, params (string Field, bool Approve, string? Reason)[] decisions)
        => x.Service.ReviewCorrectionAsync(x.Parish, id, new ReviewProfileCorrectionDto
        {
            OperationId = Guid.NewGuid(), Version = version, Decisions = decisions.Select(d => new FieldDecisionDto { Field = d.Field, Approve = d.Approve, Reason = d.Reason }).ToArray()
        }, default);
}
