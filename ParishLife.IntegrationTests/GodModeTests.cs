// Purpose: verifies the owner's "god mode" rules for super admins (28 November 2026) through the real local services, Identity and storage.
// Main tests: A_super_admin_makes_and_removes_another_super_admin — only a verified account with an authenticator can become one, never by
// itself; the new super admin passes every parish permission and the clergy check for its own acts, and loses both when removed.

using Microsoft.Extensions.DependencyInjection;
using ParishLife.Api.DTOs.Administration;
using ParishLife.Api.Interfaces.Services.Organizations;
using ParishLife.Api.Models;
using ParishLife.Api.Services.Administration;
using ParishLife.IntegrationTests.Support;
using Xunit;

namespace ParishLife.IntegrationTests;

public class GodModeTests
{
    [Fact]
    public async Task A_super_admin_makes_and_removes_another_super_admin()
    {
        await using var f = new LocalBackendFixture();
        await f.InitializeAsync();
        var s = await IndependentParishScenario.CreateAsync(f);
        var status = f.Services.GetRequiredService<AccountStatusService>();
        var directory = f.Services.GetRequiredService<PlatformDirectoryService>();
        var access = f.Services.GetRequiredService<IParishAccess>();
        var clergy = f.Services.GetRequiredService<IClergyAuthority>();
        var staff = await f.CreateVerifiedStaffAsync();
        var member = await f.CreateVerifiedMemberAsync();
        async Task<AccountStatusActionDto> RequestFor(string account) => new()
        {
            OperationId = Guid.NewGuid(), Version = (await directory.AccountAsync(account, default)).Version, Reason = "Owner asked"
        };

        // Before: an ordinary staff account passes neither check.
        f.As(staff);
        await Assert.ThrowsAsync<DomainException>(() => access.RequireAsync(s.Parish, Permissions.FinanceRead, default));
        await Assert.ThrowsAsync<DomainException>(() => clergy.RequireAsync(s.Parish, staff, "Priest", default));

        f.As(f.FirstAdmin);
        Assert.Equal("mfa_required", (await Assert.ThrowsAsync<DomainException>(async () => await status.MakeOperatorAsync(member, await RequestFor(member), default))).Code);
        Assert.Equal("MadeSuperAdmin", (await status.MakeOperatorAsync(staff, await RequestFor(staff), default)).Action);
        Assert.True((await directory.AccountAsync(staff, default)).Value.PlatformOperator);

        f.As(staff);
        await access.RequireAsync(s.Parish, Permissions.FinanceRead, default);
        await clergy.RequireAsync(s.Parish, staff, "Priest", default);
        Assert.Equal("independent_operator_required",
            (await Assert.ThrowsAsync<DomainException>(async () => await status.RemoveOperatorAsync(staff, await RequestFor(staff), default))).Code);
        // A named priest other than the caller is still checked.
        await Assert.ThrowsAsync<DomainException>(() => clergy.RequireAsync(s.Parish, member, "Priest", default));

        f.As(f.FirstAdmin);
        Assert.Equal("RemovedSuperAdmin", (await status.RemoveOperatorAsync(staff, await RequestFor(staff), default)).Action);
        f.As(staff);
        await Assert.ThrowsAsync<DomainException>(() => access.RequireAsync(s.Parish, Permissions.FinanceRead, default));
        await Assert.ThrowsAsync<DomainException>(() => clergy.RequireAsync(s.Parish, staff, "Priest", default));
    }
}
