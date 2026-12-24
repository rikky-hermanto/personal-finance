using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;
using PersonalFinance.Tests.Support;
using static PersonalFinance.Tests.Cashflow.CashflowRows;

namespace PersonalFinance.Tests.Features.Liabilities;

/// <summary>
/// The Liabilities routes through the real Program: sign-in, route allowlist, model binding, assembly-scanned
/// handlers and validators, and the exception middleware, with FakePostgrest as the database. These tests name
/// no Liabilities type, so they hold the HTTP contract still while the code behind it moves.
/// The fake does not check RLS or SQL.
/// </summary>
public sealed class LiabilitiesHttpTests : IAsyncLifetime
{
    private static readonly Guid Id = Guid.Parse("bbbbbbbb-0000-0000-0000-0000000000b1");
    private static readonly Guid AssetId = Guid.Parse("aaaaaaaa-0000-0000-0000-0000000000a1");

    private FakePostgrest _fake = null!;
    private WebApplicationFactory<PersonalFinance.Api.Program> _factory = null!;
    private HttpClient _http = null!;

    public async Task InitializeAsync()
    {
        _fake = await FakePostgrest.StartAsync();
        var key = RandomNumberGenerator.GetHexString(64);
        var issuer = $"{_fake.Url}/auth/v1";
        _factory = new WebApplicationFactory<PersonalFinance.Api.Program>().WithWebHostBuilder(builder =>
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["Supabase:Url"] = _fake.Url,
                    ["Supabase:AnonKey"] = "anon",
                    ["Supabase:JwtSecret"] = key,
                    ["Supabase:JwtValidationMode"] = "LegacySecret",
                    ["Supabase:JwtIssuer"] = issuer,
                    ["Supabase:JwtAudience"] = "authenticated",
                    ["AiService:InternalApiKey"] = "unused",
                    ["AiChat:Enabled"] = "false",
                    ["CashflowPilot:Enabled"] = "true",
                })));
        _http = _factory.CreateClient();
        var jwt = new JwtSecurityToken(issuer, "authenticated",
            [new Claim("sub", TestCaller.Id.ToString()), new Claim("role", "authenticated")],
            expires: DateTime.UtcNow.AddMinutes(10),
            signingCredentials: new SigningCredentials(
                new SymmetricSecurityKey(Encoding.UTF8.GetBytes(key)), SecurityAlgorithms.HmacSha256));
        _http.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", new JwtSecurityTokenHandler().WriteToken(jwt));
    }

    public async Task DisposeAsync()
    {
        _http.Dispose();
        await _factory.DisposeAsync();
        await _fake.DisposeAsync();
    }

    private static object Row(Guid? assetId = null) => new
    {
        id = Id, user_id = TestCaller.Id, name = "KPR", liability_type = "installment", asset_id = assetId,
        principal = 240_000_000m, interest_rate = 0.095m, start_date = "2026-01-01", end_date = "2046-01-01",
        monthly_payment = 2_330_000.50m,
    };

    private static StringContent Body(string json) => new(json, Encoding.UTF8, "application/json");

    private static string UpdateBody(string name = "KPR", string type = "installment", string principal = "240000000") =>
        $$"""{"name":{{JsonSerializer.Serialize(name)}},"liabilityType":"{{type}}","principal":{{principal}}}""";

    private static readonly string[] ResponseFields =
    [
        "id", "name", "liabilityType", "accountId", "assetId", "principal", "interestRate",
        "startDate", "endDate", "monthlyPayment", "ltv",
    ];

    [Fact]
    public async Task Get_LinkedLiability_ReturnsTheListWithLoanToValue()
    {
        // Arrange. Loan to value = principal / latest asset value = 240,000,000 / 800,000,000 = 0.3 exactly.
        _fake.On("GET", "liabilities", Json(Row(AssetId)));
        _fake.On("GET", "valuations", JsonSerializer.Serialize(new
        {
            id = Guid.NewGuid(), user_id = TestCaller.Id, subject_type = "asset", subject_id = AssetId,
            value_native = 800_000_000m, currency = "IDR", fx_rate_to_idr = 1m, value_idr = 800_000_000m,
            source = "manual", valued_at = "2026-11-01T00:00:00+00:00", created_at = "2026-11-01T00:00:00+00:00",
        }));

        // Act
        var response = await _http.GetAsync("/api/liabilities");

        // Assert
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var dto = Assert.Single(JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement.EnumerateArray());
        Assert.Equal(ResponseFields, dto.EnumerateObject().Select(p => p.Name));
        Assert.Equal(0.3m, dto.GetProperty("ltv").GetDecimal());
        Assert.Equal("2026-01-01", dto.GetProperty("startDate").GetString());
        Assert.Equal("2046-01-01", dto.GetProperty("endDate").GetString());
        Assert.Contains("order=name.asc", Query(Assert.Single(_fake.RequestsTo("GET", "liabilities"))));
    }

    [Fact]
    public async Task Post_ValidLiability_ReturnsTheSavedRowWithoutLoanToValue()
    {
        // Arrange
        _fake.On("POST", "liabilities", Json(Row()), 201);

        // Act
        var response = await _http.PostAsync("/api/liabilities",
            Body("""{"name":"KPR","liabilityType":"installment","principal":240000000,"startDate":"2026-01-01"}"""));

        // Assert
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var dto = JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement;
        Assert.Equal(ResponseFields, dto.EnumerateObject().Select(p => p.Name));
        Assert.Equal(Id, dto.GetProperty("id").GetGuid());
        Assert.Equal(JsonValueKind.Null, dto.GetProperty("ltv").ValueKind);
    }

    [Fact]
    public async Task Put_ValidUpdate_ReturnsTheUpdatedRow()
    {
        // Arrange
        _fake.On("GET", "liabilities", JsonSerializer.Serialize(Row()));
        _fake.On("PATCH", "liabilities", Json(Row()));

        // Act
        var response = await _http.PutAsync($"/api/liabilities/{Id}", Body(UpdateBody(name: "KPR Rumah", principal: "200000000")));

        // Assert
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var dto = JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement;
        Assert.Equal(ResponseFields, dto.EnumerateObject().Select(p => p.Name));
        Assert.Equal("KPR Rumah", dto.GetProperty("name").GetString());
        Assert.Equal(200_000_000m, dto.GetProperty("principal").GetDecimal());
    }

    [Theory]
    [InlineData("", "installment", "240000000", "Name is required.")]
    [InlineData("KPR", "mortgage", "240000000", "LiabilityType must be one of: revolving, installment, personal.")]
    [InlineData("KPR", "installment", "0", "Principal must be positive.")]
    [InlineData("KPR", "installment", "-1", "Principal must be positive.")]
    public async Task Put_InvalidUpdate_Returns400AndWritesNothing(string name, string type, string principal, string message)
    {
        // Arrange: the row exists, so only validation can stop the write.
        _fake.On("GET", "liabilities", JsonSerializer.Serialize(Row()));
        _fake.On("PATCH", "liabilities", Json(Row()));

        // Act
        var response = await _http.PutAsync($"/api/liabilities/{Id}", Body(UpdateBody(name, type, principal)));

        // Assert
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains(message, await response.Content.ReadAsStringAsync());
        Assert.Empty(_fake.RequestsTo("PATCH", "liabilities"));
    }

    [Fact]
    public async Task PutAndDelete_UnknownId_Return404()
    {
        // Arrange: also the answer for another owner's row, which RLS hides.
        _fake.On("GET", "liabilities", """{"code":"PGRST116","message":"no rows"}""", 406);

        // Act
        var put = await _http.PutAsync($"/api/liabilities/{Id}", Body(UpdateBody()));
        var delete = await _http.DeleteAsync($"/api/liabilities/{Id}");

        // Assert
        Assert.Equal(HttpStatusCode.NotFound, put.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, delete.StatusCode);
    }

    [Fact]
    public async Task Delete_ExistingLiability_ReturnsAnEmpty200()
    {
        // Arrange
        _fake.On("GET", "liabilities", JsonSerializer.Serialize(Row()));
        _fake.On("DELETE", "liabilities", Json(Row()));

        // Act
        var response = await _http.DeleteAsync($"/api/liabilities/{Id}");

        // Assert
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Empty(await response.Content.ReadAsStringAsync());
    }
}
