"""PF-158 STEP 16: the embedding providers' own client calls, with the SDKs patched.

The factory and the Gemini vector normalization are covered in test_embedding_providers.py;
this file covers what that one does not: OpenAIEmbeddingProvider's requests and token counting,
and GeminiEmbeddingProvider's lazy client. No real call is made.
"""
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.providers.gemini_embedding import GeminiEmbeddingProvider
from app.providers.openai_embedding import OpenAIEmbeddingProvider


def _embeddings_response(vectors: list[list[float]], total_tokens: int) -> SimpleNamespace:
    return SimpleNamespace(
        data=[SimpleNamespace(embedding=v) for v in vectors],
        usage=SimpleNamespace(total_tokens=total_tokens),
    )


@pytest.fixture
def openai_sdk():
    with patch("app.providers.openai_embedding.openai.AsyncOpenAI") as cls:
        instance = MagicMock()
        instance.embeddings.create = AsyncMock()
        cls.return_value = instance
        instance.cls = cls
        yield instance


def test_openai_provider_builds_its_client_with_the_key_and_exposes_the_model(openai_sdk):
    provider = OpenAIEmbeddingProvider(api_key="test-key", model="text-embedding-3-large")

    openai_sdk.cls.assert_called_once_with(api_key="test-key")
    assert provider.model == "text-embedding-3-large"
    assert provider.last_token_count == 0


async def test_openai_embed_documents_sends_the_batch_and_counts_tokens(openai_sdk):
    openai_sdk.embeddings.create.return_value = _embeddings_response([[0.1, 0.2], [0.3, 0.4]], total_tokens=17)
    provider = OpenAIEmbeddingProvider(api_key="test-key")

    vectors = await provider.embed_documents(["KOPI KENANGAN", "GOJEK"])

    assert vectors == [[0.1, 0.2], [0.3, 0.4]]
    openai_sdk.embeddings.create.assert_awaited_once_with(
        model="text-embedding-3-small", input=["KOPI KENANGAN", "GOJEK"], encoding_format="float",
    )
    assert provider.last_token_count == 17     # EmbeddingService reads this to estimate cost


async def test_openai_embed_query_sends_one_text_and_returns_its_vector(openai_sdk):
    openai_sdk.embeddings.create.return_value = _embeddings_response([[0.5, 0.6]], total_tokens=4)
    provider = OpenAIEmbeddingProvider(api_key="test-key")

    vector = await provider.embed_query("kopi")

    assert vector == [0.5, 0.6]
    openai_sdk.embeddings.create.assert_awaited_once_with(
        model="text-embedding-3-small", input=["kopi"], encoding_format="float",
    )
    assert provider.last_token_count == 4


async def test_openai_embed_failure_propagates_and_keeps_the_previous_token_count(openai_sdk):
    openai_sdk.embeddings.create.return_value = _embeddings_response([[0.1]], total_tokens=9)
    provider = OpenAIEmbeddingProvider(api_key="test-key")
    await provider.embed_query("first")
    openai_sdk.embeddings.create.side_effect = RuntimeError("429 rate limit")

    with pytest.raises(RuntimeError, match="429"):
        await provider.embed_documents(["second"])

    assert provider.last_token_count == 9


def test_gemini_embedding_without_an_api_key_raises_a_clear_error():
    with pytest.raises(ValueError, match="GEMINI_API_KEY is not set"):
        GeminiEmbeddingProvider(api_key="")._get_client()


def test_gemini_embedding_builds_the_sdk_client_once_and_reuses_it():
    with patch("app.providers.gemini_embedding.genai.Client") as sdk:
        provider = GeminiEmbeddingProvider(api_key="test-key")
        first, second = provider._get_client(), provider._get_client()

    assert first is second is sdk.return_value
    sdk.assert_called_once_with(api_key="test-key")
