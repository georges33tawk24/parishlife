// Purpose: the owner's appointment and plan requests of 2 December 2026, through real local services and isolated storage: accounts are found
// by name only by those who appoint; invitations need no acceptance or review date and no typed reference (Verbal, Document or Both with a
// private attached file); restrictions are one note; lists name the appointee; a church of another archdiocese is named as such; super admins
// list bishop appointments; a plan's decimal places come from its currency; and a person not on ParishLife is invited by email and claims
// the invitation with its private link once signed up with that address (owner, 8 December 2026).
// Main tests: one per request, each with its refusals (wrong person, recovery session, short search, wrong file, foreign file).

using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using ParishLife.Api.DTOs.Billing;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Identity;
using ParishLife.Api.Models;
using ParishLife.Api.Models.Enums;
using ParishLife.Api.Services.Billing;
using ParishLife.Api.Services.Organizations;
using ParishLife.IntegrationTests.Support;
using Xunit;

namespace ParishLife.IntegrationTests;

public class AppointmentOwnerRequestTests
{
    private static readonly byte[] Pdf = Encoding.ASCII.GetBytes("%PDF-1.4\n% isolated appointment decree fixture\n%%EOF\n");

    private static async Task<LocalBackendFixture> StartAsync()
    {
        var fixture = new LocalBackendFixture();
        await fixture.InitializeAsync();
        return fixture;
    }

    private static InviteStaffAppointmentDto Invite(LocalBackendFixture f, string version, string account) => new()
    {
        OperationId = Guid.NewGuid(),
        ScopeVersion = version,
        AccountId = Guid.Parse(account),
        Role = StaffAppointmentRole.Priest,
        Allows = [Permissions.PeopleRead, Permissions.SacramentsRecord],
        StartsAt = f.Clock.Now,
        EndsAt = f.Clock.Now.AddDays(60),
        Reason = "Isolated appointment without typed references",
        EvidenceKind = AppointmentEvidenceKind.Verbal,
        CurrentPassword = "isolated-fixture-long-password",
        CurrentCode = RealIdentityWorkflowTests.FixtureCode()
    };

    [Fact]
    public async Task Accounts_are_found_by_name_only_by_those_who_appoint_bounded_masked_and_without_the_caller()
    {
        await using var f = await StartAsync();
        var scenario = await StaffAppointmentScenario.CreateAsync(f);
        var search = f.Services.GetRequiredService<AppointmentCandidateService>();

        f.As(f.Nominee); // the seated bishop
        var found = await search.SearchAsync(scenario.Organization, "other@", 10, null, default);
        var other = Assert.Single(found.Items);
        Assert.Equal((f.Other, "o***@fixture.example", "Isolated account"), (other.AccountId, other.MaskedEmail, other.DisplayName));
        Assert.DoesNotContain((await search.SearchAsync(scenario.Organization, "fixture.example", 20, null, default)).Items, c => c.AccountId == f.Nominee);
        Assert.Equal("invalid_input", (await Assert.ThrowsAsync<DomainException>(() => search.SearchAsync(scenario.Organization, " o ", 10, null, default))).Code);

        // Paged: at most the requested size, with a continuation token while more remain.
        for (var i = 0; i < 3; i++)
            await f.CreateVerifiedStaffAsync();
        f.As(f.Nominee);
        var first = await search.SearchAsync(scenario.Organization, "staff-", 2, null, default);
        Assert.Equal(2, first.Items.Count);
        var second = await search.SearchAsync(scenario.Organization, "staff-", 2, first.ContinuationToken, default);
        Assert.Single(second.Items);
        Assert.Null(second.ContinuationToken);

        // A super admin may search too; an ordinary account and a recovery session may not.
        f.As(f.FirstAdmin);
        Assert.Single((await search.SearchAsync(scenario.Organization, "other@", 10, null, default)).Items);
        f.As(f.Other);
        Assert.Equal("bishop_authority_required", (await Assert.ThrowsAsync<DomainException>(() => search.SearchAsync(scenario.Organization, "nominee", 10, null, default))).Code);
        f.AsRecovery(f.Nominee);
        await Assert.ThrowsAsync<DomainException>(() => search.SearchAsync(scenario.Organization, "other@", 10, null, default));

        // A suspended account is not offered.
        var users = f.Services.GetRequiredService<UserManager<ParishUser>>();
        var account = (await users.FindByIdAsync(f.Other))!;
        account.Suspended = true;
        Assert.True((await users.UpdateAsync(account)).Succeeded);
        f.As(f.Nominee);
        Assert.Empty((await search.SearchAsync(scenario.Organization, "other@", 10, null, default)).Items);
    }

    [Fact]
    public async Task An_invitation_needs_no_dates_or_typed_reference_and_keeps_restrictions_and_an_attached_document()
    {
        await using var f = await StartAsync();
        var scenario = await StaffAppointmentScenario.CreateAsync(f);
        var evidence = f.Services.GetRequiredService<AppointmentEvidenceService>();
        string Version() => scenario.Parishes.GetAsync(scenario.Parish, default).GetAwaiter().GetResult()!.Version;

        f.As(f.Nominee);
        var verbal = Invite(f, Version(), f.Other);
        verbal.Restrictions = "No weddings outside the parish church";
        var invited = await scenario.Service.InviteAsync(scenario.Organization, scenario.Parish, verbal, default);
        Assert.Equal(f.Clock.Now.AddDays(14), invited.AcceptBy);
        Assert.Null(invited.ReviewDueAt);
        Assert.Equal(("Verbal", AppointmentEvidenceKind.Verbal, "No weddings outside the parish church"),
            (invited.EvidenceReference, invited.EvidenceKind, invited.Restrictions));
        // A short appointment gets half the time left to answer, so the deadline stays before its end.
        var shortOne = Invite(f, Version(), await f.CreateVerifiedStaffAsync());
        shortOne.EndsAt = f.Clock.Now.AddDays(6);
        f.As(f.Nominee);
        Assert.Equal(f.Clock.Now.AddDays(3), (await scenario.Service.InviteAsync(scenario.Organization, scenario.Parish, shortOne, default)).AcceptBy);

        // Document: the file is uploaded first (PDF, JPEG or PNG by content) and named by the invitation.
        Assert.Equal("invalid_file", (await Assert.ThrowsAsync<DomainException>(() =>
            evidence.UploadAsync(scenario.Organization, Guid.NewGuid(), "decree.pdf", "image/png", Pdf, default))).Code);
        var file = await evidence.UploadAsync(scenario.Organization, Guid.NewGuid(), "decree.pdf", "application/pdf", Pdf, default);
        var documented = Invite(f, Version(), await f.CreateVerifiedStaffAsync());
        f.As(f.Nominee);
        documented.EvidenceKind = AppointmentEvidenceKind.Document;
        Assert.Equal("invalid_evidence", (await Assert.ThrowsAsync<DomainException>(() =>
            scenario.Service.InviteAsync(scenario.Organization, scenario.Parish, documented, default))).Code);
        documented.EvidenceFileId = Guid.Parse(file.Id);
        var withDocument = await scenario.Service.InviteAsync(scenario.Organization, scenario.Parish, documented, default);
        Assert.Equal(("Document: decree.pdf (file " + file.Id + ")", file.Id), (withDocument.EvidenceReference, withDocument.EvidenceFileId));
        var verbalWithFile = Invite(f, Version(), await f.CreateVerifiedStaffAsync());
        verbalWithFile.EvidenceFileId = Guid.Parse(file.Id);
        f.As(f.Nominee);
        Assert.Equal("invalid_evidence", (await Assert.ThrowsAsync<DomainException>(() =>
            scenario.Service.InviteAsync(scenario.Organization, scenario.Parish, verbalWithFile, default))).Code);
        Assert.Equal(Pdf, (await evidence.DownloadAsync(scenario.Organization, file.Id, default)).Content);

        // A file of another archdiocese is not this appointment's evidence; nobody else uploads or opens the files.
        var elsewhere = await f.OrganizationAsync();
        f.As(f.FirstAdmin); // a super admin, in an archdiocese with no seated bishop
        var foreign = await evidence.UploadAsync(elsewhere, Guid.NewGuid(), "other.pdf", "application/pdf", Pdf, default);
        var foreignEvidence = Invite(f, Version(), await f.CreateVerifiedStaffAsync());
        f.As(f.Nominee);
        foreignEvidence.EvidenceKind = AppointmentEvidenceKind.Both;
        foreignEvidence.EvidenceFileId = Guid.Parse(foreign.Id);
        Assert.Equal("resource_not_found", (await Assert.ThrowsAsync<DomainException>(() =>
            scenario.Service.InviteAsync(scenario.Organization, scenario.Parish, foreignEvidence, default))).Code);
        f.As(f.Other);
        await Assert.ThrowsAsync<DomainException>(() => evidence.DownloadAsync(scenario.Organization, file.Id, default));
        await Assert.ThrowsAsync<DomainException>(() => evidence.UploadAsync(scenario.Organization, Guid.NewGuid(), "x.pdf", "application/pdf", Pdf, default));

        // The list names each appointee for those who appoint; the nominee's own view carries no evidence.
        f.As(f.Nominee);
        var listed = (await scenario.Service.ListAsync(scenario.Organization, scenario.Parish, 25, null, default)).Items.Single(r => r.Value.Id == invited.Id);
        Assert.Equal(("Isolated account", "Verbal"), (listed.Value.AccountName, listed.Value.EvidenceReference));
        f.As(f.Other);
        var own = await scenario.Service.GetAsync(scenario.Organization, scenario.Parish, invited.Id, default);
        Assert.Equal((null, (AppointmentEvidenceKind?)null, "No weddings outside the parish church"),
            (own.Value.EvidenceReference, own.Value.EvidenceKind, own.Value.Restrictions));
    }

    [Fact]
    public async Task A_church_outside_the_archdiocese_is_named_as_such_only_to_those_who_appoint()
    {
        await using var f = await StartAsync();
        var scenario = await StaffAppointmentScenario.CreateAsync(f);
        f.As(f.FirstAdmin);
        var outside = await f.Services.GetRequiredService<ParishService>().RegisterAsync(new RegisterParishDto
        {
            OperationId = Guid.NewGuid(),
            Name = "Isolated parish elsewhere",
            Locality = "Fixture locality",
            Contact = "fixture.example"
        }, default);
        f.As(f.Nominee);
        Assert.Equal("parish_not_in_archdiocese", (await Assert.ThrowsAsync<DomainException>(() =>
            scenario.Service.ScopeAsync(scenario.Organization, outside.Id, default))).Code);
        Assert.Equal("parish_not_in_archdiocese", (await Assert.ThrowsAsync<DomainException>(() =>
            scenario.Service.ListAsync(scenario.Organization, outside.Id, 25, null, default))).Code);
        f.As(f.Other);
        Assert.NotEqual("parish_not_in_archdiocese", (await Assert.ThrowsAsync<DomainException>(() =>
            scenario.Service.ListAsync(scenario.Organization, outside.Id, 25, null, default))).Code);
        // The church under the archdiocese still opens.
        f.As(f.Nominee);
        Assert.Equal(scenario.Parish, (await scenario.Service.ScopeAsync(scenario.Organization, scenario.Parish, default)).Value.ParishId);
    }

    [Fact]
    public async Task A_bishop_proposal_needs_no_dates_or_typed_reference_and_super_admins_list_them_with_names()
    {
        await using var f = await StartAsync();
        var organization = await f.OrganizationAsync();
        var bishops = f.Services.GetRequiredService<BishopAppointmentService>();
        f.As(f.FirstAdmin);
        var file = await f.Services.GetRequiredService<AppointmentEvidenceService>()
            .UploadAsync(organization, Guid.NewGuid(), "bull.pdf", "application/pdf", Pdf, default);
        var org = (await f.Services.GetRequiredService<ParishLife.Api.Interfaces.Repositories.Organizations.IParishRepository>().GetArchdioceseAsync(organization, default))!;
        var proposal = await bishops.ProposeAsync(organization, new ProposeBishopAppointmentDto
        {
            OperationId = Guid.NewGuid(),
            OrganizationVersion = org.Version,
            AccountId = Guid.Parse(f.Nominee),
            StartsAt = f.Clock.Now,
            EvidenceKind = AppointmentEvidenceKind.Both,
            EvidenceFileId = Guid.Parse(file.Id),
            Reason = "Isolated proposal without typed references"
        }, default);
        Assert.Equal((f.Clock.Now.AddDays(14), (DateTimeOffset?)null), (proposal.AcceptBy, proposal.ReviewDueAt));
        Assert.Equal("Verbal and document: bull.pdf (file " + file.Id + ")", proposal.EvidenceReference);

        var listed = Assert.Single((await bishops.ListAsync(organization, 25, null, default)).Items);
        Assert.Equal((proposal.Id, "Isolated account", AppointmentEvidenceKind.Both, file.Id),
            (listed.Value.Id, listed.Value.AccountName, listed.Value.EvidenceKind, listed.Value.EvidenceFileId));
        f.As(f.Nominee);
        Assert.Equal(FailureKind.NotFound, (await Assert.ThrowsAsync<DomainException>(() => bishops.ListAsync(organization, 25, null, default))).Kind);
    }

    [Fact]
    public async Task A_plan_takes_its_decimal_places_from_a_known_currency()
    {
        await using var f = await StartAsync();
        var billing = f.Services.GetRequiredService<BillingService>();
        f.As(f.FirstAdmin);
        PublishPlanDto Plan(string currency, decimal amount, int? units = null) => new()
        {
            OperationId = Guid.NewGuid(), Name = "Isolated plan " + currency, Amount = amount, Currency = currency, MinorUnits = units,
            TermMonths = 12, Modules = ["core", "office"]
        };
        Assert.Equal(0, (await billing.PublishPlanAsync(Plan("LBP", 1_500_000m), default)).Price.MinorUnits);
        Assert.Equal(2, (await billing.PublishPlanAsync(Plan("usd", 99.50m), default)).Price.MinorUnits);
        Assert.Equal("invalid_money", (await Assert.ThrowsAsync<DomainException>(() => billing.PublishPlanAsync(Plan("LBP", 10.5m), default))).Code);
        Assert.Equal("invalid_money", (await Assert.ThrowsAsync<DomainException>(() => billing.PublishPlanAsync(Plan("XAU", 10m), default))).Code);
        Assert.Equal(1, (await billing.PublishPlanAsync(Plan("XAU", 10.5m, 1), default)).Price.MinorUnits);
    }

    [Fact]
    public async Task A_person_not_on_ParishLife_is_invited_by_email_and_claims_it_with_the_link_after_signing_up_with_that_address()
    {
        await using var f = await StartAsync();
        var scenario = await StaffAppointmentScenario.CreateAsync(f);
        var users = f.Services.GetRequiredService<UserManager<ParishUser>>();
        string Version() => scenario.Parishes.GetAsync(scenario.Parish, default).GetAwaiter().GetResult()!.Version;
        InviteStaffAppointmentDto ByEmail(string name, string email)
        {
            var request = Invite(f, Version(), f.Other);
            (request.AccountId, request.InviteeName, request.InviteeEmail) = (null, name, email);
            return request;
        }

        f.As(f.Nominee);
        var invited = await scenario.Service.InviteAsync(scenario.Organization, scenario.Parish, ByEmail("Father Elie", " New.Priest@Fixture.example "), default);
        Assert.Equal(("", "Father Elie", "n***@fixture.example", "Invited"), (invited.AccountId, invited.AccountName, invited.PendingEmail, invited.Status));
        var token = Assert.IsType<string>(invited.ClaimToken);
        Assert.False(invited.InviteEmailSent); // isolated tests send no email; the inviter shares the link shown
        var stored = Assert.Single((await scenario.Service.ListAsync(scenario.Organization, scenario.Parish, 25, null, default)).Items, r => r.Value.Id == invited.Id);
        Assert.Equal(("Father Elie", (string?)null), (stored.Value.AccountName, stored.Value.ClaimToken));

        // One way to name the person, not both and not neither.
        var both = Invite(f, Version(), f.Other);
        (both.InviteeName, both.InviteeEmail) = ("Both", "both@fixture.example");
        Assert.Equal("nominee_choice", (await Assert.ThrowsAsync<DomainException>(() => scenario.Service.InviteAsync(scenario.Organization, scenario.Parish, both, default))).Code);
        var neither = ByEmail("Nobody", "");
        Assert.Equal("nominee_required", (await Assert.ThrowsAsync<DomainException>(() => scenario.Service.InviteAsync(scenario.Organization, scenario.Parish, neither, default))).Code);

        // An email an active verified account has confirmed is invited as that account directly: no link.
        var known = (await users.FindByIdAsync(f.Other))!;
        known.EmailConfirmed = true;
        Assert.True((await users.UpdateAsync(known)).Succeeded);
        f.As(f.Nominee);
        var direct = await scenario.Service.InviteAsync(scenario.Organization, scenario.Parish, ByEmail("Other", known.Email!), default);
        Assert.Equal((f.Other, (string?)null), (direct.AccountId, direct.ClaimToken));

        // The person signs up with the invited address. Only that confirmed account claims it, with the right link.
        var newcomer = await f.CreateConfirmedEmailAccountAsync("new.priest@fixture.example");
        ClaimStaffAppointmentDto Claim(string secret) => new()
        {
            OperationId = Guid.NewGuid(), ArchdioceseId = Guid.Parse(scenario.Organization), ParishId = Guid.Parse(scenario.Parish),
            AppointmentId = Guid.Parse(invited.Id), Token = secret
        };
        f.As(f.Other); // holds the link, but signed up with another address
        Assert.Equal("invite_email_mismatch", (await Assert.ThrowsAsync<DomainException>(() => scenario.Service.ClaimAsync(Claim(token), default))).Code);
        f.As(newcomer, mfa: false);
        Assert.Equal("appointment_unavailable", (await Assert.ThrowsAsync<DomainException>(() => scenario.Service.ClaimAsync(Claim(token[..^2] + "xx"), default))).Code);
        var claimed = await scenario.Service.ClaimAsync(Claim(token), default);
        Assert.Equal((newcomer, "Invited", (string?)null), (claimed.AccountId, claimed.Status, claimed.PendingEmail));
        Assert.Equal(newcomer, (await scenario.Service.ClaimAsync(Claim(token), default)).AccountId); // the same account again: unchanged
        Assert.Contains((await scenario.Service.OwnAsync(25, null, default)).Items, r => r.Value.Id == invited.Id);
        f.As(f.Other);
        Assert.Equal("appointment_unavailable", (await Assert.ThrowsAsync<DomainException>(() => scenario.Service.ClaimAsync(Claim(token), default))).Code);

        // Then it is answered as any invitation: with the authenticator.
        f.As(newcomer);
        var row = await scenario.Service.GetAsync(scenario.Organization, scenario.Parish, invited.Id, default);
        var accepted = await scenario.Service.DecideAsync(scenario.Organization, scenario.Parish, invited.Id,
            new DecideStaffAppointmentDto { OperationId = Guid.NewGuid(), Version = row.Version, Accept = true }, default);
        Assert.Equal((newcomer, "Active"), (accepted.AccountId, accepted.Status));
    }
}
