// Purpose: represents domain exception business state and rules.
// Main members: Code, Kind, NotFound (the uniform "The requested … is unavailable." 404 failure).

using ParishLife.Api.Models.Enums;

namespace ParishLife.Api.Models;

public sealed class DomainException(string code, string message, FailureKind kind = FailureKind.Validation) : Exception(message)
{
    public string Code { get; } = code;
    public FailureKind Kind { get; } = kind;

    public static DomainException NotFound(string what = "resource")
        => new("resource_not_found", $"The requested {what} is unavailable.", FailureKind.NotFound);
}
