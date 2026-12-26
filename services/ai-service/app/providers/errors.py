"""Vendor-neutral failures. `code` is one of the error codes in ai-service.md."""


class ProviderError(RuntimeError):
    code = "llm_parse_error"


class ProviderRateLimited(ProviderError):
    code = "llm_rate_limited"


class ProviderUnavailable(ProviderError):
    code = "provider_unavailable"


class ProviderTruncated(ProviderError):
    code = "response_truncated"
