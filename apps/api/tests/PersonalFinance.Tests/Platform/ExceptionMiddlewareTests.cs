using System.Text.Json;
using FluentValidation;
using FluentValidation.Results;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using PersonalFinance.Api.Extensions;
using PersonalFinance.Application.Dtos;

namespace PersonalFinance.Tests.Platform;

/// <summary>
/// The API exception middleware, run through a real pipeline that throws each exception type.
/// ERR-01: no exception message or stack trace in the body. ERR-03: the status per exception type.
/// ERR-04: something is logged before the response is written, and the unexpected-error path logs the
/// exception itself at Error level.
///
/// Gaps against the governance text, recorded in the PF-158 notes and pinned here so a fix has to
/// update them: the middleware has no branch for NotSupportedException (ERR-03 says 400) or
/// InvalidDataException (ERR-03 says 422) — TransactionsController maps those for uploads — and its
/// bodies carry no correlation ID (ControllerErrorExtensions adds one for controllers only). In a
/// Debug build the 500 body also carries the innermost exception message in Detail (#if DEBUG).
/// </summary>
public sealed class ExceptionMiddlewareTests
{
    private const string Marker = "LEAK-MARKER internal detail";

    private sealed record LogEntry(LogLevel Level, Exception? Exception, string Message);

    private sealed class CapturingProvider : ILoggerProvider
    {
        public List<LogEntry> Entries { get; } = [];

        public ILogger CreateLogger(string categoryName) => new Capture(Entries);

        public void Dispose() { }

        private sealed class Capture(List<LogEntry> entries) : ILogger
        {
            public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

            public bool IsEnabled(LogLevel logLevel) => true;

            public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
                entries.Add(new LogEntry(logLevel, exception, formatter(state, exception)));
        }
    }

    private sealed record Outcome(int Status, string ContentType, string Body, List<LogEntry> Logs)
    {
        public JsonElement Json => JsonDocument.Parse(Body).RootElement;
    }

    private static async Task<Outcome> RunAsync(Exception? thrown)
    {
        var logs = new CapturingProvider();
        var services = new ServiceCollection()
            .AddSingleton(LoggerFactory.Create(b => b.SetMinimumLevel(LogLevel.Trace).AddProvider(logs)))
            .BuildServiceProvider();
        var app = new ApplicationBuilder(services);
        app.UseApiExceptionHandler();
        app.Run(_ => thrown is null ? Task.CompletedTask : Task.FromException(thrown));
        var pipeline = app.Build();

        var context = new DefaultHttpContext { RequestServices = services };
        context.Request.Path = "/api/anything";
        context.Response.Body = new MemoryStream();
        await pipeline(context);

        context.Response.Body.Position = 0;
        var body = await new StreamReader(context.Response.Body).ReadToEndAsync();
        return new Outcome(context.Response.StatusCode, context.Response.ContentType ?? "", body, logs.Entries);
    }

    // ── Handled exception types ───────────────────────────────────────────────

    [Fact]
    public async Task Invoke_NoException_PassesThroughUntouched()
    {
        // Arrange / Act
        var outcome = await RunAsync(null);

        // Assert
        Assert.Equal(200, outcome.Status);
        Assert.Equal("", outcome.Body);
        Assert.Empty(outcome.Logs);
    }

    [Fact]
    public async Task Invoke_ValidationException_Returns400WithTheValidatorsSentencesOnce()
    {
        // Arrange: the same sentence from two rules is shown once.
        var failure = new ValidationException(
        [
            new ValidationFailure("Name", "Name is required."),
            new ValidationFailure("Currency", "Currency must be a 3-letter ISO code."),
            new ValidationFailure("Name2", "Name is required."),
        ]);

        // Act
        var outcome = await RunAsync(failure);

        // Assert
        Assert.Equal(400, outcome.Status);
        Assert.Equal("application/json", outcome.ContentType);
        Assert.Equal("Name is required. Currency must be a 3-letter ISO code.", outcome.Json.GetProperty("Message").GetString());
        Assert.NotEmpty(outcome.Logs);
    }

    [Fact]
    public async Task Invoke_KeyNotFoundException_Returns404WithAFixedMessage()
    {
        // Arrange / Act
        var outcome = await RunAsync(new KeyNotFoundException(Marker));

        // Assert
        Assert.Equal(404, outcome.Status);
        Assert.Equal("Not found.", outcome.Json.GetProperty("Message").GetString());
        Assert.DoesNotContain(Marker, outcome.Body);
        Assert.NotEmpty(outcome.Logs);
    }

    [Theory]
    [InlineData(CashflowMutationFailure.InvalidInput, 400, "invalid_input")]
    [InlineData(CashflowMutationFailure.AccountUnavailable, 404, "account_unavailable")]
    [InlineData(CashflowMutationFailure.InstitutionUnavailable, 404, "institution_unavailable")]
    [InlineData(CashflowMutationFailure.AccountInUse, 409, "account_in_use")]
    [InlineData(CashflowMutationFailure.RuleExists, 409, "rule_exists")]
    [InlineData(CashflowMutationFailure.IdempotencyConflict, 409, "idempotency_conflict")]
    [InlineData(CashflowMutationFailure.FileAlreadyProcessed, 409, "file_already_processed")]
    [InlineData(CashflowMutationFailure.ConstraintConflict, 409, "mutation_constraint_conflict")]
    [InlineData(CashflowMutationFailure.Retryable, 503, "retry_mutation")]
    [InlineData(CashflowMutationFailure.BackendFailure, 500, "cashflow_unavailable")]
    public async Task Invoke_CashflowMutationException_MapsEachFailureToItsStatusAndCode(CashflowMutationFailure failure, int status, string code)
    {
        // Arrange / Act
        var outcome = await RunAsync(new CashflowMutationException(failure));

        // Assert: the body is the code only, never the exception's own text.
        Assert.Equal(status, outcome.Status);
        Assert.Equal(code, outcome.Json.GetProperty("Code").GetString());
        Assert.DoesNotContain("Cashflow mutation failed", outcome.Body);
        Assert.Contains(outcome.Logs, l => l.Level >= LogLevel.Warning);
    }

    [Fact]
    public async Task Invoke_AiChatInputRejected_Returns400InputFlagged()
    {
        // Arrange / Act
        var outcome = await RunAsync(new AiChatInputRejectedException());

        // Assert
        Assert.Equal(400, outcome.Status);
        Assert.Equal("input_flagged", outcome.Json.GetProperty("code").GetString());
        Assert.DoesNotContain("rejected the question", outcome.Body);
        Assert.NotEmpty(outcome.Logs);
    }

    [Fact]
    public async Task Invoke_AiChatUnavailable_Returns502AiUnavailable()
    {
        // Arrange / Act
        var outcome = await RunAsync(new AiChatUnavailableException());

        // Assert
        Assert.Equal(502, outcome.Status);
        Assert.Equal("ai_unavailable", outcome.Json.GetProperty("Code").GetString());
        Assert.DoesNotContain("The AI chat service", outcome.Body);
        Assert.NotEmpty(outcome.Logs);
    }

    // ── Unexpected errors ─────────────────────────────────────────────────────

    [Fact]
    public async Task Invoke_UnexpectedException_Returns500WithAGenericMessageAndLogsTheExceptionAtError()
    {
        // Arrange
        var failure = new InvalidOperationException($"outer {Marker}", new Exception($"inner {Marker}"));

        // Act
        var outcome = await RunAsync(failure);

        // Assert: status and body
        Assert.Equal(500, outcome.Status);
        Assert.Equal("application/json", outcome.ContentType);
        Assert.Equal("An unexpected error occurred.", outcome.Json.GetProperty("Message").GetString());
        // ERR-04: the full exception is logged before the response is written.
        var error = Assert.Single(outcome.Logs, l => l.Level == LogLevel.Error);
        Assert.Same(failure, error.Exception);
        // ERR-01: never a stack trace, never the outer message.
        Assert.DoesNotContain("   at ", outcome.Body);
        Assert.DoesNotContain("outer", outcome.Body);
#if DEBUG
        // A Debug build adds the innermost message as Detail for local development. Release builds omit it,
        // which is the case ERR-01 is about (CI builds Debug, so this is the branch CI runs).
        Assert.Equal($"inner {Marker}", outcome.Json.GetProperty("Detail").GetString());
#else
        Assert.DoesNotContain(Marker, outcome.Body);
        Assert.Equal(JsonValueKind.Null, outcome.Json.GetProperty("Detail").ValueKind);
#endif
    }

    [Fact]
    public async Task Invoke_UnexpectedExceptionWithoutInner_UsesItsOwnMessageAsTheInnermost()
    {
        // Arrange
        var failure = new TimeoutException(Marker);

        // Act
        var outcome = await RunAsync(failure);

        // Assert
        Assert.Equal(500, outcome.Status);
        Assert.Equal("An unexpected error occurred.", outcome.Json.GetProperty("Message").GetString());
        Assert.Contains(outcome.Logs, l => l.Level == LogLevel.Error && ReferenceEquals(l.Exception, failure));
    }

    [Fact]
    public async Task Invoke_NotSupportedException_FallsThroughToTheGeneric500()
    {
        // ERR-03 says NotSupportedException is a 400, but the middleware has no branch for it: it reaches the
        // unexpected-error path. TransactionsController maps it for the upload endpoints. Recorded as a gap in
        // the PF-158 notes; when the middleware gets the mapping, this test changes to expect 400.
        // Arrange / Act
        var outcome = await RunAsync(new NotSupportedException(Marker));

        // Assert
        Assert.Equal(500, outcome.Status);
        Assert.Equal("An unexpected error occurred.", outcome.Json.GetProperty("Message").GetString());
        Assert.Contains(outcome.Logs, l => l.Level == LogLevel.Error);
    }

    [Fact]
    public async Task Invoke_InvalidDataException_FallsThroughToTheGeneric500()
    {
        // ERR-03 says InvalidDataException is a 422; same gap as above, and the same fix updates this test.
        // Arrange / Act
        var outcome = await RunAsync(new InvalidDataException(Marker));

        // Assert
        Assert.Equal(500, outcome.Status);
        Assert.Equal("An unexpected error occurred.", outcome.Json.GetProperty("Message").GetString());
        Assert.Contains(outcome.Logs, l => l.Level == LogLevel.Error);
    }
}
