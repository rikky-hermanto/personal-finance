using PersonalFinance.Application.Features.Liabilities;

namespace PersonalFinance.Tests.Features.Liabilities;

/// <summary>Updates carry the same name, type and principal checks as creates.</summary>
public class UpdateLiabilityTests
{
    private static UpdateLiabilityCommand Command(
        string name = "KPR Rumah", string type = "installment", decimal principal = 500_000_000m) =>
        new(Guid.NewGuid(), name, type, principal, InterestRate: null, EndDate: null, MonthlyPayment: null);

    [Theory]
    [InlineData("revolving")]
    [InlineData("installment")]
    [InlineData("personal")]
    public void Validate_KnownType_Passes(string type)
    {
        // Act
        var result = new UpdateLiabilityCommandValidator().Validate(Command(type: type));

        // Assert
        Assert.True(result.IsValid);
    }

    [Theory]
    [InlineData("", "installment", 1, "Name")]
    [InlineData("   ", "installment", 1, "Name")]
    [InlineData("KPR", "", 1, "LiabilityType")]
    [InlineData("KPR", "mortgage", 1, "LiabilityType")]
    [InlineData("KPR", "installment", 0, "Principal")]
    [InlineData("KPR", "installment", -1, "Principal")]
    public void Validate_InvalidField_FailsOnThatFieldOnly(string name, string type, int principal, string field)
    {
        // Act
        var result = new UpdateLiabilityCommandValidator().Validate(Command(name, type, principal));

        // Assert
        Assert.False(result.IsValid);
        Assert.Equal([field], result.Errors.Select(e => e.PropertyName).Distinct());
    }
}
