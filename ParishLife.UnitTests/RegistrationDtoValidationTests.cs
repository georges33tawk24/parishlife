// Purpose: checks the registration request DTOs as ASP.NET model validation sees them, which service-level tests skip.
// Main tests: a form without consent leaves the consent wording empty and still validates (owner, 30 November 2026: every
// "Open registration" from the calendar and every New form without wording was refused with "The ConsentText field is required").

using System.ComponentModel.DataAnnotations;
using ParishLife.Api.DTOs.Registrations;
using Xunit;

namespace ParishLife.Tests;

public class RegistrationDtoValidationTests
{
    [Fact]
    public void A_form_without_consent_may_leave_the_consent_wording_empty()
    {
        var request = new ConfigureRegistrationDto
        {
            OperationId = Guid.NewGuid(), Capacity = 100, Currency = "USD", Precision = 2, ChildAgeThreshold = 18,
            ConsentRequired = false, ConsentText = ""
        };
        var problems = new List<ValidationResult>();
        Assert.True(Validator.TryValidateObject(request, new ValidationContext(request), problems, true),
            string.Join("; ", problems.Select(p => p.ErrorMessage)));
    }
}
