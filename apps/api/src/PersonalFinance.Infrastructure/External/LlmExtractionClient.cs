using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Logging;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;

namespace PersonalFinance.Infrastructure.External;

public class LlmExtractionClient : ILlmExtractionClient
{
    private readonly HttpClient _http;
    private readonly ILogger<LlmExtractionClient> _logger;
    private readonly IStatementImportReport _report;

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    public LlmExtractionClient(HttpClient http, ILogger<LlmExtractionClient> logger, IStatementImportReport report)
    {
        _http = http;
        _logger = logger;
        _report = report;
    }

    public async Task<List<TransactionDto>> ParsePdfAsync(
        Stream pdf, string fileName, string? bankHint, string? password,
        CancellationToken ct = default)
    {
        using var content = new MultipartFormDataContent();
        var fileContent = new StreamContent(pdf);
        fileContent.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("application/pdf");
        content.Add(fileContent, "file", fileName);
        if (bankHint is not null)
            content.Add(new StringContent(bankHint), "bank_hint");
        if (password is not null)
            content.Add(new StringContent(password), "password");

        _logger.LogInformation("Forwarding PDF to AI service | file={FileName} | bankHint={BankHint}", fileName, bankHint ?? "null");

        var response = await _http.PostAsync("/parse-pdf", content, ct);

        if (response.StatusCode == System.Net.HttpStatusCode.UnprocessableEntity)
            throw new NotSupportedException("AI service: invalid PDF format or unsupported file.");

        if (!response.IsSuccessStatusCode)
        {
            var body = await response.Content.ReadAsStringAsync(ct);
            _logger.LogError("AI service returned {StatusCode}: {Body}", (int)response.StatusCode, body);
            var detail = ExtractDetail(body);

            if (detail.Contains("provider_unavailable", StringComparison.Ordinal) ||
                detail.Contains("llm_rate_limited", StringComparison.Ordinal) ||
                detail.Contains("UNAVAILABLE", StringComparison.OrdinalIgnoreCase) ||
                detail.Contains("high demand", StringComparison.OrdinalIgnoreCase) ||
                detail.Contains("503", StringComparison.Ordinal))
            {
                throw new LlmExtractionException(
                    "The AI reading service is temporarily busy. Please wait a moment and try again.",
                    isTransient: true);
            }

            throw new LlmExtractionException($"AI service error: {detail}");
        }

        var parsed = await response.Content.ReadFromJsonAsync<PdfParseResponse>(JsonOptions, ct)
            ?? throw new LlmExtractionException("AI service returned an empty response.");

        _logger.LogInformation("AI service parsed {Count} transactions, skipped {Skipped}, pages {Pages}",
            parsed.TotalParsed, parsed.SkippedRows, parsed.PagesProcessed);

        return MapRows(parsed.Transactions, parsed.SkippedRows);
    }

    public async Task<List<TransactionDto>> ParseImageAsync(
        Stream image, string fileName, string contentType, string? bankHint,
        CancellationToken ct = default)
    {
        using var content = new MultipartFormDataContent();
        var fileContent = new StreamContent(image);
        fileContent.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue(contentType);
        content.Add(fileContent, "file", fileName);
        if (bankHint is not null)
            content.Add(new StringContent(bankHint), "bank_hint");

        _logger.LogInformation("Forwarding image to AI service | file={FileName} | contentType={ContentType} | bankHint={BankHint}",
            fileName, contentType, bankHint ?? "null");

        var response = await _http.PostAsync("/parse-image", content, ct);

        if (response.StatusCode == System.Net.HttpStatusCode.UnprocessableEntity ||
            response.StatusCode == System.Net.HttpStatusCode.RequestEntityTooLarge)
        {
            var errBody = await response.Content.ReadAsStringAsync(ct);
            throw new NotSupportedException($"AI service rejected image: {ExtractDetail(errBody)}");
        }

        if (!response.IsSuccessStatusCode)
        {
            var body = await response.Content.ReadAsStringAsync(ct);
            _logger.LogError("AI service returned {StatusCode}: {Body}", (int)response.StatusCode, body);
            throw new LlmExtractionException($"AI service error: {ExtractDetail(body)}");
        }

        var parsed = await response.Content.ReadFromJsonAsync<ImageParseResponse>(JsonOptions, ct)
            ?? throw new LlmExtractionException("AI service returned an empty response.");

        _logger.LogInformation("AI service parsed {Count} image transactions, skipped {Skipped}",
            parsed.TotalParsed, parsed.SkippedRows);

        return MapRows(parsed.Transactions, parsed.SkippedRows);
    }

    private static string ExtractDetail(string body)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.TryGetProperty("detail", out var d) ? d.GetString() ?? body : body;
        }
        catch { return body; }
    }

    /// <summary>Rows without a complete ISO date are counted for the preview, never given a guessed date.</summary>
    private List<TransactionDto> MapRows(List<TransactionResult> results, int skippedByService)
    {
        var rows = results.Select(r => (Result: r, Date: ReadIsoDate(r.Date))).ToList();
        _report.AddUnreadRows(skippedByService + rows.Count(r => r.Date is null));
        return rows.Where(r => r.Date is not null).Select(r => MapToDto(r.Result, r.Date!.Value)).ToList();
    }

    // The contract is ISO 8601. DateTime.Parse would also take "03/04/2025" and read it by the host's
    // culture. An offset is dropped, not applied: dates keep the statement's own clock time (StatementDate).
    private static DateTime? ReadIsoDate(string text) =>
        DateTimeOffset.TryParseExact(text, ["yyyy-MM-dd", "yyyy-MM-ddTHH:mm:ss", "yyyy-MM-ddTHH:mm:ssK", "yyyy-MM-ddTHH:mm:ss.FFFFFFFK"],
            CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var date)
            ? DateTime.SpecifyKind(date.DateTime, DateTimeKind.Utc)
            : null;

    private static TransactionDto MapToDto(TransactionResult r, DateTime date) => new()
    {
        Date = date,
        Description = r.Description,
        Remarks = r.Remarks,
        Flow = r.Flow,
        Type = r.Type,
        Category = r.Category,
        AccountName = r.AccountName,
        AmountIdr = r.AmountIdr,
        Currency = r.Currency,
        ExchangeRate = r.ExchangeRate,
        StatementBalance = r.StatementBalance,
        Balance = r.StatementBalance ?? 0,
    };

    // ── Response models (mirror Python ParseResponse / PdfParseResponse) ─────

    private sealed class ImageParseResponse
    {
        public List<TransactionResult> Transactions { get; set; } = [];
        public int TotalParsed { get; set; }
        public int SkippedRows { get; set; }
    }

    private sealed class PdfParseResponse
    {
        public List<TransactionResult> Transactions { get; set; } = [];
        public int TotalParsed { get; set; }
        public int SkippedRows { get; set; }
        public int PagesProcessed { get; set; }
    }

    private sealed class TransactionResult
    {
        public string Date { get; set; } = string.Empty;
        public string Description { get; set; } = string.Empty;
        public string Remarks { get; set; } = string.Empty;
        public string Flow { get; set; } = "DB";
        public string Type { get; set; } = "Expense";
        public decimal AmountIdr { get; set; }
        public string Currency { get; set; } = "IDR";
        public decimal? ExchangeRate { get; set; }
        public decimal? StatementBalance { get; set; }
        public string AccountName { get; set; } = string.Empty;
        public string Category { get; set; } = "Uncategorized";
    }
}
