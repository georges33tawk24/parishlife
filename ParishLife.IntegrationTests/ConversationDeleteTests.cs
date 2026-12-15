// Purpose: verifies that only a super admin deletes an inbox chat (owner, 15 December 2026): it is hidden from everyone and kept in storage,
// the audit names who deleted which chat and when, and everyone else (member, office staff, the parish's appointed priest, a super admin without
// the authenticator, a recovery session, a signed-out visitor) is refused.
// Main tests: Only_a_super_admin_deletes_a_chat_and_it_is_hidden_from_everyone, The_delete_route_refuses_visitors_and_recovery_sessions.

using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using ParishLife.Api.DTOs.Communications;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.DTOs.People;
using ParishLife.Api.DTOs.Ministries;
using ParishLife.Api.Interfaces.Repositories.Common;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Communications;
using ParishLife.Api.Services.Ministries;
using ParishLife.Api.Services.Organizations;
using ParishLife.Api.Services.People;
using ParishLife.IntegrationTests.Support;
using Xunit;

namespace ParishLife.IntegrationTests;

public class ConversationDeleteTests
{
    [Fact]
    public async Task Only_a_super_admin_deletes_a_chat_and_it_is_hidden_from_everyone()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var staff = await StaffAppointmentScenario.CreateAsync(f);
        await staff.ActivateOfficeAsync(["core", "office", "requests"]);
        var appointment = await staff.AcceptAsync(await staff.InviteAsync(f.Other, allows: [Permissions.PeopleRead, Permissions.PeopleWrite]));
        var office = await f.CreateVerifiedStaffAsync();
        f.As(f.FirstAdmin);
        await f.Services.GetRequiredService<ParishService>().GrantAsync(staff.Parish, new GrantAccessDto
        {
            OperationId = Guid.NewGuid(), Version = (await staff.Parishes.GetAsync(staff.Parish, default))!.Version,
            AccountId = Guid.Parse(office), Allows = [Permissions.CommunicationsManage], StartsAt = f.Clock.Now
        }, default);
        var member = await f.CreateVerifiedMemberAsync();
        f.AsAppointment(f.Other, appointment.Id);
        var person = await f.Services.GetRequiredService<PeopleService>().CreateAsync(staff.Parish, new CreatePersonDto
        {
            OperationId = Guid.NewGuid(), GivenName = "Isolated", FamilyName = "Parishioner", BirthDate = new DateOnly(1980, 1, 1)
        }, default);
        await f.Services.GetRequiredService<MinistryPersonLinkService>().LinkAsync(staff.Parish, new LinkMinistryPersonDto
        {
            OperationId = Guid.NewGuid(), AccountId = Guid.Parse(member), PersonId = Guid.Parse(person.Id), EvidenceReference = "Isolated reviewed identity"
        }, default);
        var inbox = f.Services.GetRequiredService<InboxService>();
        var parish = staff.Parish;
        const string Secret = "Isolated private words";

        f.As(member, mfa: false);
        var chat = await inbox.StartAsync(parish, new StartConversationDto { OperationId = Guid.NewGuid(), Body = Secret }, default);
        var delete = new DeleteConversationDto { OperationId = Guid.NewGuid() };

        // Everyone but a super admin signed in with the authenticator, as themself, finds nothing to delete.
        async Task RefusedAsync() => Assert.Equal("resource_not_found",
            (await Assert.ThrowsAsync<DomainException>(() => inbox.DeleteAsync(parish, chat.Id, new DeleteConversationDto { OperationId = Guid.NewGuid() }, default))).Code);
        f.As(member, mfa: false);
        await RefusedAsync();
        f.As(office);
        await RefusedAsync();
        f.AsAppointment(f.Other, appointment.Id); // the parish's appointed clergy
        await RefusedAsync();
        f.As(f.FirstAdmin, mfa: false);
        await RefusedAsync();
        f.AsRecovery(f.FirstAdmin);
        await RefusedAsync();
        f.As(office);
        Assert.Contains(await inbox.ListAsync(parish, default), c => c.Id == chat.Id);

        f.As(f.FirstAdmin);
        var deleted = await inbox.DeleteAsync(parish, chat.Id, delete, default);
        Assert.Equal((chat.Id, "Deleted"), (deleted.Id, deleted.Status));
        Assert.Equal(deleted.Id, (await inbox.DeleteAsync(parish, chat.Id, delete, default)).Id); // the same operation replays
        await Assert.ThrowsAsync<DomainException>(() => inbox.DeleteAsync(parish, chat.Id, new DeleteConversationDto { OperationId = Guid.NewGuid() }, default));

        // Gone for everyone in it and for the office: not listed, not readable, nothing can be added.
        f.As(member, mfa: false);
        Assert.DoesNotContain(await inbox.ListAsync(parish, default), c => c.Id == chat.Id);
        await Assert.ThrowsAsync<DomainException>(() => inbox.MessagesAsync(parish, chat.Id, default));
        await Assert.ThrowsAsync<DomainException>(() => inbox.PostAsync(parish, chat.Id, new PostInboxMessageDto { OperationId = Guid.NewGuid(), Body = "Still there?" }, default));
        f.As(office);
        Assert.DoesNotContain(await inbox.ListAsync(parish, default), c => c.Id == chat.Id);
        await Assert.ThrowsAsync<DomainException>(() => inbox.MessagesAsync(parish, chat.Id, default));

        // Hidden, not erased: the chat and its message stay stored; the audit names who deleted which chat and when, never the words.
        var records = f.Services.GetRequiredService<IRecordTransactions>();
        var scope = RecordScopes.Parish(parish);
        var stored = (await records.ReadAsync<Conversation>(scope, "conversation:" + chat.Id, default))!.Value;
        Assert.Equal(f.FirstAdmin, stored.DeletedBy);
        Assert.NotNull(stored.DeletedAt);
        Assert.Single(await records.CollectAsync<InboxMessage>(scope, "inboxMessage", default, 10, RecordConditions.Equal("conversationId", chat.Id)));
        var audit = (await records.ReadAsync<AuditRecord>(scope, "audit:" + Guard.Id(delete.OperationId), default))!.Value;
        Assert.Equal(("inbox.delete", f.FirstAdmin, chat.Id, stored.DeletedAt), (audit.Action, audit.ActorId, audit.ResourceId, (DateTimeOffset?)audit.At));
        var trail = JsonSerializer.Serialize(await records.PageAsync<JsonElement>(scope, "audit", 100, null, default))
            + JsonSerializer.Serialize(await records.PageAsync<JsonElement>(scope, "operation", 100, null, default));
        Assert.DoesNotContain(Secret, trail);

        // Writing to the office again starts a new chat.
        f.As(member, mfa: false);
        var again = await inbox.StartAsync(parish, new StartConversationDto { OperationId = Guid.NewGuid(), Body = "Hello again" }, default);
        Assert.NotEqual(chat.Id, again.Id);
        Assert.Equal(again.Id, Assert.Single(await inbox.ListAsync(parish, default)).Id);
    }

    [Fact]
    public async Task The_delete_route_refuses_visitors_and_recovery_sessions()
    {
        await using var factory = new ApiFactory();
        var route = $"/api/parishes/{Guid.NewGuid():N}/inbox/{Guid.NewGuid():N}/delete";
        var body = new { operationId = Guid.NewGuid() };

        using var visitor = factory.Client();
        await CsrfAsync(visitor);
        Assert.Equal(HttpStatusCode.Unauthorized, (await visitor.PostAsJsonAsync(route, body)).StatusCode);

        using var recovery = factory.Client(ApiFactory.OperatorId);
        recovery.DefaultRequestHeaders.Add("X-Scenario-Recovery", "true");
        await CsrfAsync(recovery);
        var refused = await recovery.PostAsJsonAsync(route, body);
        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
        Assert.Contains("recovery_session_restricted", await refused.Content.ReadAsStringAsync());

        using var member = factory.Client(Guid.NewGuid().ToString("N"), mfa: true);
        await CsrfAsync(member);
        Assert.Equal(HttpStatusCode.NotFound, (await member.PostAsJsonAsync(route, body)).StatusCode);
    }

    private static async Task CsrfAsync(HttpClient client)
    {
        var token = await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>();
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", token.GetProperty("token").GetString());
    }
}
