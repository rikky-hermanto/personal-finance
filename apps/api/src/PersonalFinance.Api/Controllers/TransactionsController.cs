using System.Globalization;
using CsvHelper;
using MediatR;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using PersonalFinance.Api.Extensions;
using PersonalFinance.Api.Models;
using PersonalFinance.Application.Commands;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Application.Services;
using PersonalFinance.Domain.Entities;
using PersonalFinance.Infrastructure.External;
using static Supabase.Postgrest.Constants;

namespace PersonalFinance.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class TransactionsController : ControllerBase
{
    private static readonly HashSet<string> ImageContentTypes =
        ["image/png", "image/jpeg", "image/webp"];

    private readonly ILogger<TransactionsController> _logger;
    private readonly IStatementImportService _statementImportService;
    private readonly IBankIdentifier _bankIdentifier;
    private readonly ITransactionService _transactionService;
    private readonly ICategoryRuleService _categoryRuleService;
    private readonly IDashboardService _dashboardService;
    private readonly ILlmExtractionClient _llmClient;
    private readonly IMediator _mediator;
    private readonly IFileStorageService _fileStorageService;
    private readonly ITransactionPipelineService _pipelineService;
    private readonly Supabase.Client _supabase;
    private readonly ICurrentUser _caller;
    private readonly ICashflowMutationService _cashflowMutations;
    private readonly ILlmSearchClient _searchClient;
    private readonly IConfiguration _configuration;
    private readonly IUploadFileValidator _uploadFileValidator;
    private readonly IStatementImportReport _importReport;
    private readonly TimeSpan _parseTimeout;

    public TransactionsController(
        ILogger<TransactionsController> logger,
        IStatementImportService statementImportService,
        IBankIdentifier bankIdentifier,
        ITransactionService transactionService,
        ICategoryRuleService categoryRuleService,
        IDashboardService dashboardService,
        ILlmExtractionClient llmClient,
        IMediator mediator,
        IFileStorageService fileStorageService,
        ITransactionPipelineService pipelineService,
        Supabase.Client supabase,
        ICurrentUser caller,
        ICashflowMutationService cashflowMutations,
        ILlmSearchClient searchClient,
        IConfiguration configuration,
        IUploadFileValidator uploadFileValidator,
        IOptions<UploadOptions> uploadOptions,
        IStatementImportReport importReport)
    {
        _logger = logger;
        _statementImportService = statementImportService;
        _bankIdentifier = bankIdentifier;
        _transactionService = transactionService;
        _categoryRuleService = categoryRuleService;
        _dashboardService = dashboardService;
        _llmClient = llmClient;
        _mediator = mediator;
        _fileStorageService = fileStorageService;
        _pipelineService = pipelineService;
        _supabase = supabase;
        _caller = caller;
        _cashflowMutations = cashflowMutations;
        _searchClient = searchClient;
        _configuration = configuration;
        _uploadFileValidator = uploadFileValidator;
        _importReport = importReport;
        _parseTimeout = TimeSpan.FromSeconds(Math.Max(1, uploadOptions.Value.ParseTimeoutSeconds));
    }

    [HttpGet("health")]
    public IActionResult HealthCheck() => Ok(new { status = "Healthy" });

    [HttpPost("categorize-preview")]
    public async Task<IActionResult> CategorizePreview([FromBody] CategorizePreviewRequest request)
    {
        if (request.Descriptions is not { Count: > 0 })
            return BadRequest(new { Message = "At least one description is required." });

        var results = await _mediator.Send(
            new CategorizePreviewCommand(request.Descriptions, request.AvailableCategories ?? []));

        return Ok(new { Results = results });
    }

    [HttpGet("supported-types")]
    public IActionResult GetSupportedTypes()
    {
        var supported = new[]
        {
            new { Bank = "BCA",       Types = new[] { "text/csv", "application/pdf" } },
            new { Bank = "NeoBank",   Types = new[] { "text/csv", "application/pdf" } },
            new { Bank = "Superbank", Types = new[] { "text/csv", "application/pdf" } },
            new { Bank = "Wise",      Types = new[] { "text/csv", "application/pdf" } },
            new { Bank = "BankJago",  Types = new[] { "image/png", "image/jpeg", "image/webp" } },
            new { Bank = "Standard",  Types = new[] { "text/csv" } }
        };
        return Ok(supported);
    }

    [HttpPost("upload-preview")]
    [RequestSizeLimit(10 * 1024 * 1024)]
    public async Task<IActionResult> UploadPreview(
        IFormFile file,
        [FromForm] string? pdfPassword = null,
        [FromForm] string? bankHint = null,
        [FromForm] string? dateFormat = null)
    {
        if (file == null || file.Length == 0)
            return BadRequest(new { Message = "File is empty." });

        var allowedContentTypes = new[] { "text/csv", "application/pdf", "image/png", "image/jpeg", "image/webp" };
        if (!allowedContentTypes.Contains(file.ContentType))
            return BadRequest(new { Message = "Unsupported file type. Upload a CSV, PDF, or screenshot (PNG/JPEG/WEBP)." });

        try
        {
            using var mainStream = new MemoryStream();
            await file.CopyToAsync(mainStream);
            mainStream.Position = 0;

            if (!await _uploadFileValidator.ValidateAsync(mainStream, file.ContentType))
                return BadRequest(new { Message = FileContentMismatchMessage });
            mainStream.Position = 0;

            var hash = CalculateFileHash(mainStream);
            mainStream.Position = 0;

            _logger.LogInformation("File uploaded: {FileName}, Hash: {Hash}", file.FileName, hash);

            if (await _transactionService.IsFileProcessedAsync(hash))
            {
                _logger.LogWarning("File already processed: {Hash}", hash);
                return Conflict(new { Message = "This file has already been processed.", Hash = hash });
            }

            List<TransactionDto> transactions;

            if (ImageContentTypes.Contains(file.ContentType))
            {
                transactions = await _llmClient.ParseImageAsync(mainStream, file.FileName, file.ContentType, bankHint);
            }
            else
            {
                using var parseBudget = StartParseBudget();
                var bank = await WithinParseBudgetAsync(
                    () => _bankIdentifier.IdentifyAsync(mainStream, file.ContentType, pdfPassword), parseBudget.Token);
                if (bank == null)
                    return BadRequest(new { Message = "Bank format not recognised. Supported: BCA, NeoBank, Superbank, Wise." });

                mainStream.Position = 0;
                transactions = await WithinParseBudgetAsync(
                    () => _statementImportService.ImportAsync(mainStream, bank, pdfPassword, dateFormat), parseBudget.Token);
            }

            await ResolveAccountIdsAsync(transactions);

            var allTransactions = await _transactionService.IdentifyDuplicatesAsync(transactions);
            return Ok(new { Transactions = allTransactions, Hash = hash, _importReport.UnreadRows });
        }
        catch (Exception ex)
        {
            return UploadFailure(ex);
        }
    }

    /// <summary>
    /// Stub for the future event-driven upload pipeline (PF-S11).
    ///
    /// For PDFs and images: uploads to Supabase Storage and returns 202 Accepted immediately.
    /// The intent is that a Database Webhook fires on Storage INSERT, triggers the Python AI service
    /// to extract transactions, and Realtime pushes the result back to the frontend — but that
    /// webhook pipeline does not exist yet, so the 202 is currently a dead end.
    ///
    /// For CSVs: falls back to synchronous parse (upload → download → parse → return), making it
    /// functionally identical to upload-preview but with an unnecessary Storage round-trip.
    ///
    /// Do not call this from the frontend until PF-S11 (Supabase Webhook → AI → Realtime) is wired up.
    /// </summary>
    [HttpPost("upload-preview-new")]
    [RequestSizeLimit(10 * 1024 * 1024)]
    public async Task<IActionResult> UploadPreviewNEW(
        IFormFile file,
        [FromForm] string? pdfPassword = null,
        [FromForm] string? bankHint = null,
        [FromForm] string? dateFormat = null)
    {
        if (file == null || file.Length == 0)
            return BadRequest(new { Message = "File is empty." });

        var allowedContentTypes = new[] { "text/csv", "application/pdf", "image/png", "image/jpeg", "image/webp" };
        if (!allowedContentTypes.Contains(file.ContentType))
            return BadRequest(new { Message = "Unsupported file type. Upload a CSV, PDF, or screenshot (PNG/JPEG/WEBP)." });

        try
        {
            var isImageOrPdf = ImageContentTypes.Contains(file.ContentType) || file.ContentType == "application/pdf";

            using var fileStream = new MemoryStream();
            await file.CopyToAsync(fileStream);
            fileStream.Position = 0;

            if (!await _uploadFileValidator.ValidateAsync(fileStream, file.ContentType))
                return BadRequest(new { Message = FileContentMismatchMessage });
            fileStream.Position = 0;

            using var parseBudget = StartParseBudget();
            string bank = "UNKNOWN";
            if (!isImageOrPdf)
            {
                var idBank = await WithinParseBudgetAsync(
                    () => _bankIdentifier.IdentifyAsync(fileStream, file.ContentType, pdfPassword), parseBudget.Token);
                if (idBank == null)
                    return BadRequest(new { Message = "Bank format not recognised. Supported: BCA, NeoBank, Superbank, Wise." });
                bank = idBank;
                fileStream.Position = 0;
            }
            else
            {
                bank = bankHint ?? "UNKNOWN";
            }

            var filename = $"{Guid.NewGuid()}_{file.FileName}";
            var userId = "default-user";
            var storagePath = await _fileStorageService.UploadAsync(userId, bank, filename, fileStream, file.ContentType);

            if (isImageOrPdf)
                return Accepted(new { processing_id = storagePath, message = "File uploaded and is processing asynchronously." });

            var downloadedStream = await _fileStorageService.DownloadAsync(storagePath);
            if (downloadedStream == null)
                return StatusCode(500, new { Message = "Failed to retrieve file from storage." });

            var transactions = await WithinParseBudgetAsync(
                () => _statementImportService.ImportAsync(downloadedStream, bank, pdfPassword, dateFormat), parseBudget.Token);
            var processedTransactions = await _pipelineService.ProcessAsync(transactions);

            await ResolveAccountIdsAsync(processedTransactions);

            return Ok(processedTransactions);
        }
        catch (Exception ex)
        {
            return UploadFailure(ex);
        }
    }

    private const string FileContentMismatchMessage =
        "The file content does not match its type. Upload a CSV, PDF, or screenshot (PNG/JPEG/WEBP).";

    // PF-144: one failure mapping for both upload actions. Status codes follow ERR-03 and
    // stay as they were; bodies carry a fixed message and correlation ID, never exception text (ERR-01).
    private ObjectResult UploadFailure(Exception exception)
    {
        switch (exception)
        {
            case NotSupportedException:
                return this.LoggedError(_logger, exception, 400, "This file type or format is not supported.");
            case LlmExtractionException { IsTransient: true }:
                Response.Headers.Append("Retry-After", "30");
                return this.LoggedError(_logger, exception, 503, "The AI reading service is temporarily busy.");
            case LlmExtractionException:
                return this.LoggedError(_logger, exception, 422, "The AI service could not read this file.");
            case StatementFormatException unreadable:
                return this.LoggedError(_logger, exception, 422, unreadable.UserMessage);
            case InvalidDataException:
                return this.LoggedError(_logger, exception, 422, "This file could not be read as a bank statement.");
            case ParseTimeoutException:
                return this.LoggedError(_logger, exception, 422,
                    "Reading this file took too long. Check the file is a valid bank statement and try again.");
            default:
                return this.LoggedError(_logger, exception, 500,
                    "File processing failed. Check the file is a valid bank statement and try again.");
        }
    }

    private CancellationTokenSource StartParseBudget()
    {
        var budget = CancellationTokenSource.CreateLinkedTokenSource(HttpContext.RequestAborted);
        budget.CancelAfter(_parseTimeout);
        return budget;
    }

    // SEC-02: identification and import take no cancellation token, and PDF parsing is
    // synchronous CPU work, so it runs on the thread pool and the request stops waiting
    // when the budget runs out. The abandoned parse finishes in the background.
    private async Task<T> WithinParseBudgetAsync<T>(Func<Task<T>> work, CancellationToken budget)
    {
        try
        {
            return await Task.Run(work, budget).WaitAsync(budget);
        }
        catch (OperationCanceledException ex) when (budget.IsCancellationRequested && !HttpContext.RequestAborted.IsCancellationRequested)
        {
            throw new ParseTimeoutException(_parseTimeout, ex);
        }
    }

    private sealed class ParseTimeoutException(TimeSpan timeout, Exception inner)
        : TimeoutException($"Statement parsing exceeded {timeout.TotalSeconds:0} seconds.", inner);

    [HttpPost("submit")]
    public async Task<IActionResult> SubmitTransactions([FromBody] SubmitTransactionsRequest request)
    {
        if (request.RequestId == Guid.Empty || request.Transactions is not { Count: > 0 and <= 5000 })
            return BadRequest(new { Code = "invalid_import" });

        try
        {
            var result = await _cashflowMutations.SubmitAsync(request.RequestId,
                request.Transactions, request.FileHash, request.FileName, HttpContext.RequestAborted);
            await AfterImportAsync(result);
            return Ok(result);
        }
        catch (CashflowMutationException ex)
        {
            return MutationError(ex);
        }
    }

    /// <summary>Post-commit work for a successful import: embedding enrichment and, once per batch that
    /// inserted rows, the Journey recalculation trigger (PF-152). CancellationToken.None so a closed
    /// tab cannot leave scores stale.</summary>
    private async Task AfterImportAsync(CashflowImportResult result)
    {
        await QueueEmbeddingAsync(result.InsertedIds);
        if (result.InsertedCount > 0)
            await _mediator.Publish(new TransactionsSubmittedEvent(_caller.UserId, result.InsertedCount),
                CancellationToken.None);
    }
    /// <summary>
    /// PF-S15: embed newly imported rows for chat search, for the importing user only.
    /// Rows are read owner-scoped inside the request; the AI call runs in the background
    /// with the owner captured now, because ICurrentUser is gone once the request ends.
    /// Embedding is optional enrichment: any failure is a warning, never a failed import.
    /// </summary>
    private async Task QueueEmbeddingAsync(IReadOnlyList<int> insertedIds)
    {
        if (!_configuration.GetValue<bool>("AiChat:Enabled") || insertedIds.Count == 0) return;
        var ownerId = _caller.UserId;
        List<EmbedItemRequest> items;
        try
        {
            items = await LoadEmbedItemsAsync(insertedIds, ownerId);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Could not load {Count} imported transactions for embedding", insertedIds.Count);
            return;
        }
        if (items.Count == 0) return;

        var searchClient = _searchClient;
        var logger = _logger;
        _ = Task.Run(async () =>
        {
            try
            {
                await searchClient.EmbedTransactionsAsync(items, ownerId);
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Background embed failed for {Count} transactions", items.Count);
            }
        }, CancellationToken.None);
    }

    private async Task<List<EmbedItemRequest>> LoadEmbedItemsAsync(IReadOnlyList<int> ids, Guid ownerId)
    {
        var rows = await _supabase.From<Transaction>()
            .Filter("user_id", Operator.Equals, ownerId.ToString())
            .Filter("id", Operator.In, ids.Select(id => (object)id).ToList())
            .Get();
        var accountIds = rows.Models.Where(t => t.AccountId.HasValue)
            .Select(t => (object)t.AccountId!.Value.ToString()).Distinct().ToList();
        var accountNames = accountIds.Count == 0
            ? new Dictionary<Guid, string>()
            : (await _supabase.From<Account>()
                .Filter("user_id", Operator.Equals, ownerId.ToString())
                .Filter("id", Operator.In, accountIds)
                .Get()).Models.ToDictionary(a => a.Id, a => a.Name);
        return rows.Models
            .Where(t => t.Id > 0)
            .Select(t => new EmbedItemRequest(
                TransactionId: t.Id,
                Description: t.Description,
                Remarks: t.Remarks ?? "",
                Category: t.Category ?? "",
                Wallet: t.AccountId is { } accountId && accountNames.TryGetValue(accountId, out var name) ? name : ""))
            .ToList();
    }

    public class SubmitTransactionsRequest
    {
        public Guid RequestId { get; set; }
        public List<TransactionDto> Transactions { get; set; } = [];
        public string? FileHash { get; set; }
        public string? FileName { get; set; }
    }

    public record CategorizePreviewRequest(
        List<string> Descriptions,
        List<string>? AvailableCategories);

    [HttpGet]
    public async Task<IActionResult> GetTransactions(
        [FromQuery] Guid?   accountId = null,
        [FromQuery] string? category  = null,
        [FromQuery] string? type      = null,
        [FromQuery] string? search    = null,
        [FromQuery] string  sortOrder = "desc",
        [FromQuery] int     page      = 1,
        [FromQuery] int     pageSize  = 50)
    {
        pageSize = Math.Clamp(pageSize, 1, 200);
        page     = Math.Max(page, 1);

        var result = await _transactionService.GetTransactionPageAsync(
            page, pageSize, accountId, search, category, type, sortOrder);

        return Ok(result);
    }

    [HttpGet("{id:int}")]
    public async Task<IActionResult> GetTransactionById(int id)
    {
        var transaction = await _transactionService.GetTransactionByIdAsync(id);
        if (transaction == null) return NotFound();
        return Ok(transaction);
    }

    [HttpGet("aggregated")]
    public async Task<IActionResult> GetDashboardData(
        [FromQuery] Guid? accountId = null,
        [FromQuery] int? year = null,
        [FromQuery] int? month = null,
        [FromQuery] int months = 6)
    {
        var data = await _dashboardService.GetDashboardDataAsync(accountId, year, month, months);
        return Ok(data);
    }

    [HttpGet("statement")]
    public async Task<IActionResult> GetCashflowStatement(
        [FromQuery] int months = 6,
        [FromQuery] Guid? accountId = null,
        [FromQuery] string groupBy = "quarterly")
    {
        var data = await _dashboardService.GetCashflowStatementAsync(months, accountId, groupBy);
        return Ok(data);
    }

    [HttpGet("account-summaries")]
    public async Task<IActionResult> GetAccountSummaries([FromQuery] int months = 12)
    {
        var since = DateTime.UtcNow.AddMonths(-months);

        var accountsResult = await _supabase.From<Account>()
            .Filter("user_id", Operator.Equals, _caller.UserId.ToString())
            .Filter("include_in_cashflow", Operator.Equals, "true")
            .Order("name", Ordering.Ascending)
            .Get();

        var institutionsResult = await _supabase.From<Institution>()
            .Filter("user_id", Operator.Equals, _caller.UserId.ToString())
            .Get();
        var instMap = institutionsResult.Models.ToDictionary(i => i.Id, i => i.Name);

        var txRows = await _transactionService.GetTransactionsWithBalanceAsync();
        var grouped = txRows
            .Where(t => t.Date >= since)
            .Where(t => t.AccountId.HasValue)
            .GroupBy(t => t.AccountId!.Value)
            .ToDictionary(
                g => g.Key,
                g => new
                {
                    TotalIn  = g.Where(t => t.Type.Equals("Income",  StringComparison.OrdinalIgnoreCase)).Sum(t => t.AmountIdr),
                    TotalOut = g.Where(t => t.Type.Equals("Expense", StringComparison.OrdinalIgnoreCase)).Sum(t => t.AmountIdr),
                    Count    = g.Count()
                });

        var summaries = accountsResult.Models
            .Where(a => grouped.ContainsKey(a.Id))
            .Select(a =>
        {
            grouped.TryGetValue(a.Id, out var stats);
            var totalIn  = stats?.TotalIn  ?? 0m;
            var totalOut = stats?.TotalOut ?? 0m;
            return new
            {
                AccountId       = a.Id,
                AccountName     = a.Name,
                InstitutionId   = a.InstitutionId,
                InstitutionName = a.InstitutionId.HasValue && instMap.TryGetValue(a.InstitutionId.Value, out var n) ? n : string.Empty,
                Currency        = a.Currency,
                TotalIn         = totalIn,
                TotalOut        = totalOut,
                NetPosition     = totalIn - totalOut,
                TransactionCount = stats?.Count ?? 0
            };
        });

        return Ok(summaries);
    }

    [HttpGet("resolve-alias")]
    public async Task<IActionResult> ResolveAlias([FromQuery] string aliasText)
    {
        if (string.IsNullOrWhiteSpace(aliasText)) return BadRequest();

        var accountId = await _transactionService.ResolveAliasAsync(aliasText);
        if (accountId == null) return NotFound();

        var account = await _supabase.From<Account>()
            .Filter("user_id", Operator.Equals, _caller.UserId.ToString())
            .Filter("id", Operator.Equals, accountId.Value.ToString())
            .Single();
        if (account == null) return NotFound();

        string institutionName = string.Empty;
        if (account.InstitutionId.HasValue)
        {
            var inst = await _supabase.From<Institution>()
                .Filter("user_id", Operator.Equals, _caller.UserId.ToString())
                .Filter("id", Operator.Equals, account.InstitutionId.Value.ToString())
                .Single();
            institutionName = inst?.Name ?? string.Empty;
        }

        return Ok(new { accountId = account.Id, accountName = account.Name, institutionName });
    }

    [HttpGet("export")]
    public async Task<IActionResult> ExportCsv(
        [FromQuery] Guid? accountId,
        [FromQuery] DateTime? from,
        [FromQuery] DateTime? to)
    {
        var transactions = await _transactionService.GetTransactionsWithBalanceAsync(accountId);

        if (from.HasValue) transactions = transactions.Where(t => t.Date >= from.Value).ToList();
        if (to.HasValue)   transactions = transactions.Where(t => t.Date <= to.Value).ToList();

        var stream = new MemoryStream();
        using (var writer = new StreamWriter(stream, leaveOpen: true))
        using (var csv = new CsvWriter(writer, CultureInfo.InvariantCulture))
        {
            foreach (var header in new[] { "Date", "Item", "Remarks", "Flow", "Type", "Category", "Bank Account", "Amount", "Exc. Rate", "Amount (IDR)", "Currency" })
                csv.WriteField(header);
            await csv.NextRecordAsync();

            foreach (var t in transactions)
            {
                // ISO has one reading, so the file can be imported again; seconds are part of the duplicate check.
                csv.WriteField(t.Date.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture));
                csv.WriteField(t.Description);
                csv.WriteField(t.Remarks);
                csv.WriteField(t.Flow);
                csv.WriteField(t.Type);
                csv.WriteField(t.Category);
                csv.WriteField(t.AccountId.ToString());
                csv.WriteField(t.AmountIdr);
                csv.WriteField(t.ExchangeRate?.ToString(CultureInfo.InvariantCulture) ?? "");
                csv.WriteField(t.AmountIdr);
                csv.WriteField(t.Currency);
                await csv.NextRecordAsync();
            }
        }

        stream.Position = 0;
        return File(stream, "text/csv", $"transactions-{DateTime.UtcNow:yyyy-MM-dd}.csv");
    }

    [HttpDelete("reset")]
    [ProducesResponseType(typeof(object), StatusCodes.Status200OK)]
    public async Task<IActionResult> ResetAllTransactions()
    {
        try
        {
            var deleted = await _cashflowMutations.ResetAsync(HttpContext.RequestAborted);
            return Ok(new { deleted });
        }
        catch (CashflowMutationException ex)
        {
            return MutationError(ex);
        }
    }

    private IActionResult MutationError(CashflowMutationException exception) => exception.Failure switch
    {
        CashflowMutationFailure.InvalidInput => BadRequest(new { Code = "invalid_import" }),
        CashflowMutationFailure.AccountUnavailable => NotFound(new { Code = "account_unavailable" }),
        CashflowMutationFailure.IdempotencyConflict => Conflict(new { Code = "idempotency_conflict" }),
        CashflowMutationFailure.FileAlreadyProcessed => Conflict(new { Code = "file_already_processed" }),
        CashflowMutationFailure.ConstraintConflict => Conflict(new { Code = "import_constraint_conflict" }),
        CashflowMutationFailure.Retryable => StatusCode(503, new { Code = "retry_import" }),
        _ => StatusCode(500, new { Code = "cashflow_unavailable" })
    };

    // Resolves account_id per-transaction from each row's AccountName field.
    // All three lookups (accounts, institutions, aliases) fire in parallel — one round-trip each.
    // Scoring cascade: alias cache → normalized-contains → token-intersection against account + institution name.
    // Fuzzy matches are auto-learned into WalletAccountAlias so subsequent uploads hit the alias cache.
    private async Task ResolveAccountIdsAsync(List<TransactionDto> transactions)
    {
        var unlinked = transactions.Where(t => !t.AccountId.HasValue && !string.IsNullOrWhiteSpace(t.AccountName)).ToList();
        if (!unlinked.Any()) return;

        var distinctWallets = unlinked.Select(t => t.AccountName).Distinct(StringComparer.OrdinalIgnoreCase).ToList();

        var accountsTask      = _supabase.From<Account>()
            .Filter("user_id", Operator.Equals, _caller.UserId.ToString()).Get();
        var institutionsTask  = _supabase.From<Institution>()
            .Filter("user_id", Operator.Equals, _caller.UserId.ToString()).Get();
        var aliasTask         = _transactionService.ResolveAliasesBatchAsync(distinctWallets);
        await Task.WhenAll(accountsTask, institutionsTask, aliasTask);

        var accounts           = accountsTask.Result.Models;
        var institutionNameById = institutionsTask.Result.Models.ToDictionary(i => i.Id, i => i.Name);
        var aliasMap           = aliasTask.Result;

        var walletToAccount = new Dictionary<string, Guid?>(StringComparer.OrdinalIgnoreCase);

        foreach (var wallet in distinctWallets)
        {
            if (aliasMap.TryGetValue(wallet, out var cachedId))
            {
                walletToAccount[wallet] = cachedId;
                continue;
            }

            // The app's own export writes the account's ID in this column.
            if (Guid.TryParse(wallet, out var exportedId) && accounts.Any(a => a.Id == exportedId))
            {
                walletToAccount[wallet] = exportedId;
                continue;
            }

            var (matchId, isFuzzy) = ScoreBestMatch(wallet, accounts, institutionNameById);
            walletToAccount[wallet] = matchId;

            if (matchId.HasValue)
            {
                _logger.LogInformation("Resolved account_id {AccountId} for wallet '{Wallet}' (fuzzy={IsFuzzy})", matchId, wallet, isFuzzy);
            }
            else
                _logger.LogWarning("Could not resolve account_id for wallet '{Wallet}'", wallet);
        }

        foreach (var tx in unlinked)
        {
            if (walletToAccount.TryGetValue(tx.AccountName, out var id))
                tx.AccountId = id;
        }
    }

    private static string Normalize(string s) =>
        s.ToLowerInvariant().Replace(" ", "").Replace("-", "").Replace(".", "").Replace("_", "");

    private static readonly HashSet<string> _walletStopwords =
        ["main", "pocket", "savings", "account", "rekening", "tabungan", "card", "utama", "by"];

    private static HashSet<string> Tokenize(string s) =>
        [.. s.ToLowerInvariant()
             .Split([' ', '-', '_', '.', '(', ')'], StringSplitOptions.RemoveEmptyEntries)
             .Where(t => !_walletStopwords.Contains(t))];

    private static float ScoreCandidate(string wallet, string candidate)
    {
        var normW = Normalize(wallet);
        var normC = Normalize(candidate);
        // "-" stands for "no account in the file". It normalizes to nothing, and every name contains nothing.
        if (normW.Length == 0 || normC.Length == 0) return 0f;
        if (normW.Contains(normC) || normC.Contains(normW)) return 1f;

        var wTokens = Tokenize(wallet);
        var cTokens = Tokenize(candidate);
        if (wTokens.Count == 0 || cTokens.Count == 0) return 0f;
        return (float)wTokens.Intersect(cTokens).Count() / wTokens.Count;
    }

    private static (Guid? Id, bool IsFuzzy) ScoreBestMatch(
        string wallet,
        IReadOnlyList<Account> accounts,
        Dictionary<Guid, string> institutionNameById)
    {
        Account? best = null;
        float bestScore = 0f;

        foreach (var account in accounts)
        {
            var score = ScoreCandidate(wallet, account.Name);
            if (account.InstitutionId.HasValue &&
                institutionNameById.TryGetValue(account.InstitutionId.Value, out var instName))
            {
                // Institution name is canonical — slight preference for account-name match on tie
                var instScore = ScoreCandidate(wallet, instName) * 0.95f;
                score = Math.Max(score, instScore);
            }
            if (score > bestScore) { bestScore = score; best = account; }
        }

        const float Threshold = 0.5f;
        return bestScore >= Threshold ? (best!.Id, true) : (null, false);
    }

    private string CalculateFileHash(Stream stream)
    {
        using var sha256 = System.Security.Cryptography.SHA256.Create();
        var hashBytes = sha256.ComputeHash(stream);
        return BitConverter.ToString(hashBytes).Replace("-", "").ToLowerInvariant();
    }
}
