// Purpose: verifies the super admins' own inbox (owner, 11 December 2026): they write to each other as themselves, outside every church.
// Main tests: Super_admins_write_to_each_other_as_themselves, Nobody_else_gets_in, A_former_super_admin_is_out.

using Microsoft.Extensions.DependencyInjection;
using ParishLife.Api.DTOs.Communications;
using ParishLife.Api.DTOs.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Administration;
using ParishLife.Api.Services.Communications;
using ParishLife.Api.Services.Organizations;
using ParishLife.Api.Services.People;
using ParishLife.IntegrationTests.Support;
using Xunit;

namespace ParishLife.IntegrationTests;

public class AdministrationInboxTests
{
    private const string Space = AdministrationInbox.Id;

    private static StartConversationDto To(string account, string body = "Hello") => new()
    {
        OperationId = Guid.NewGuid(), Body = body, RecipientAccountId = Guid.Parse(account)
    };

    [Fact]
    public async Task Super_admins_write_to_each_other_as_themselves()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var inbox = f.Services.GetRequiredService<InboxService>();
        var notices = f.Services.GetRequiredService<NotificationService>();

        f.As(f.FirstAdmin);
        var other = Assert.Single(await f.Services.GetRequiredService<PlatformDirectoryService>().SuperAdminsAsync(default));
        Assert.Equal(f.SecondAdmin, other.AccountId);
        Assert.NotEmpty(other.DisplayName);
        Assert.Equal(other.DisplayName, Assert.Single(await f.Services.GetRequiredService<AccountNamesService>().ListAsync(Space, f.SecondAdmin, default)).DisplayName);
        var chat = await inbox.StartAsync(Space, To(f.SecondAdmin), default);
        Assert.Equal((AdministrationInbox.Kind, f.FirstAdmin), (chat.Kind, chat.CreatedBy));
        Assert.Equal("Stored", chat.NotificationOutcome?.Status); // the notice reached the other's account at once

        f.As(f.SecondAdmin);
        Assert.Contains((await notices.ListAsync(null, 50, null, default)).Items, n => n.Topic == "inbox.message" && n.Link == $"/api/parishes/{Space}/inbox/{chat.Id}");
        Assert.True(Assert.Single(await inbox.ListAsync(Space, default)).Unread);
        Assert.Equal("Self", Assert.Single(await inbox.MessagesAsync(Space, chat.Id, default)).Capacity); // as themself, not an office
        await inbox.PostAsync(Space, chat.Id, new PostInboxMessageDto { OperationId = Guid.NewGuid(), Body = "Hi back" }, default);
        Assert.Equal(chat.Id, (await inbox.StartAsync(Space, To(f.FirstAdmin, "One chat per person"), default)).Id);

        f.As(f.FirstAdmin);
        Assert.Equal(3, (await inbox.MessagesAsync(Space, chat.Id, default)).Count);
    }

    [Fact]
    public async Task Nobody_else_gets_in()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var inbox = f.Services.GetRequiredService<InboxService>();
        var staff = await f.CreateVerifiedStaffAsync();
        f.As(f.FirstAdmin);
        var chat = await inbox.StartAsync(Space, To(f.SecondAdmin), default);
        // only to another super admin, never to oneself or to any account
        foreach (var account in new[] { staff, f.FirstAdmin })
            Assert.Equal("invalid_input", (await Assert.ThrowsAsync<DomainException>(() => inbox.StartAsync(Space, To(account), default))).Code);

        async Task RefusedAsync()
        {
            await Assert.ThrowsAsync<DomainException>(() => inbox.StartAsync(Space, To(f.SecondAdmin), default));
            await Assert.ThrowsAsync<DomainException>(() => inbox.ListAsync(Space, default));
            await Assert.ThrowsAsync<DomainException>(() => inbox.MessagesAsync(Space, chat.Id, default));
        }
        f.As(staff);
        await RefusedAsync();
        Assert.Empty(await f.Services.GetRequiredService<AccountNamesService>().ListAsync(Space, f.FirstAdmin, default));
        f.As(f.FirstAdmin, mfa: false);
        await RefusedAsync();
        f.AsRecovery(f.FirstAdmin);
        await RefusedAsync();

        // the reserved id cannot become a church
        f.As(f.FirstAdmin);
        Assert.Equal("invalid_id", (await Assert.ThrowsAsync<DomainException>(() => f.Services.GetRequiredService<ParishService>().RegisterAsync(
            new RegisterParishDto { OperationId = Guid.Parse(Space), Name = "Isolated", Locality = "Isolated", Contact = "isolated" }, default))).Code);
    }

    [Fact]
    public async Task A_former_super_admin_is_out()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var inbox = f.Services.GetRequiredService<InboxService>();
        f.As(f.FirstAdmin);
        var chat = await inbox.StartAsync(Space, To(f.SecondAdmin), default);
        await f.WithoutOperatorAsync(f.SecondAdmin);

        f.As(f.FirstAdmin);
        await Assert.ThrowsAsync<DomainException>(() => inbox.PostAsync(Space, chat.Id, new PostInboxMessageDto { OperationId = Guid.NewGuid(), Body = "Still there?" }, default));
        Assert.Single(await inbox.MessagesAsync(Space, chat.Id, default)); // one's own side stays readable
        f.As(f.SecondAdmin);
        await Assert.ThrowsAsync<DomainException>(() => inbox.ListAsync(Space, default));
        await Assert.ThrowsAsync<DomainException>(() => inbox.MessagesAsync(Space, chat.Id, default));
    }
}
