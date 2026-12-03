// Purpose: checks the account password length (owner, 2 December 2026: at least 8 characters instead of 16) as the sign-up,
// change and reset requests see it, both in ASP.NET model validation and in the shared rule the services apply.
// Main tests: 7 characters refused and 8 accepted for sign-up, change and reset DTOs; the rule's bounds (8 and 200).

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.DTOs.Accounts;
using ParishLife.Api.Identity;
using Xunit;

namespace ParishLife.Tests;

public class PasswordRulesTests
{
    private static bool Valid(object request) =>
        Validator.TryValidateObject(request, new ValidationContext(request), new List<ValidationResult>(), true);

    [Theory]
    [InlineData(7, false)]
    [InlineData(8, true)]
    [InlineData(200, true)]
    [InlineData(201, false)]
    public void Sign_up_change_and_reset_take_passwords_of_8_to_200_characters(int length, bool accepted)
    {
        var password = new string('p', length);
        Assert.Equal(accepted, PasswordRules.IsAcceptedLength(password));
        Assert.Equal(accepted, Valid(new RegisterAccountDto
        {
            OperationId = Guid.NewGuid(), Email = "person@example.org", Password = password, DisplayName = "A person", AgeConfirmed = true
        }));
        Assert.Equal(accepted, Valid(new ChangeAccountPasswordDto
        {
            OperationId = Guid.NewGuid(), CurrentPassword = "the current password", NewPassword = password
        }));
        Assert.Equal(accepted, Valid(new ConfirmPasswordResetDto { Email = "person@example.org", Code = "123456", NewPassword = password }));
    }

    [Fact]
    public void A_missing_password_is_not_an_accepted_length() => Assert.False(PasswordRules.IsAcceptedLength(null));
}
