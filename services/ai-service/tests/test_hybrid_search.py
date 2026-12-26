import uuid
from unittest.mock import AsyncMock, MagicMock, patch
import pytest
from app.services.retriever import RetrievalService, _rrf_merge, _to_or_tsquery
from app.models import SearchResult
from tests.conftest import make_owner_conn

OWNER = uuid.UUID("11111111-1111-1111-1111-111111111111")


def test_to_or_tsquery_joins_tokens_with_or():
    assert _to_or_tsquery("tagihan listrik PLN") == "tagihan | listrik | pln"


def test_to_or_tsquery_lowercases_and_strips_punctuation():
    assert _to_or_tsquery("PLN, bulan-Maret!") == "pln | bulan | maret"


def test_to_or_tsquery_empty_input_returns_empty_string():
    assert _to_or_tsquery("   ") == ""


def test_rrf_merge_promotes_document_present_in_both_lists():
    # doc 3 appears in both lists at rank 2 and 1 respectively -> highest RRF
    vector_ids = [1, 3, 5]
    bm25_ids = [3, 2, 4]
    result = _rrf_merge(vector_ids, bm25_ids)
    assert result[0] == 3


def test_rrf_merge_documents_only_in_one_list_still_included():
    vector_ids = [1, 2]
    bm25_ids = [3, 4]
    result = _rrf_merge(vector_ids, bm25_ids)
    assert set(result) == {1, 2, 3, 4}


def test_rrf_merge_doc_in_both_lists_beats_rank_one_in_single_list():
    # 7 is rank-2 in BOTH lists -> 2/(60+2); 5 and 9 are rank-1 in ONE list each -> 1/(60+1)
    # co-occurrence beats a single top rank -- the heart of RRF
    result = _rrf_merge([5, 7], [9, 7])
    assert result[0] == 7


def test_rrf_merge_empty_bm25_falls_back_to_vector_order():
    vector_ids = [5, 3, 1]
    result = _rrf_merge(vector_ids, [])
    assert result == [5, 3, 1]


def _make_mock_row(transaction_id=1, similarity=0.0, description="TRANSFER PLN",
                    date="2026-03-01", amount_idr=250000.0, flow="DB", wallet="BCA",
                    category="Bills & Utilities"):
    data = {
        "transaction_id": transaction_id,
        "id": transaction_id,
        "similarity": similarity,
        "description": description,
        "date": date,
        "amount_idr": amount_idr,
        "flow": flow,
        "wallet": wallet,
        "category": category,
    }
    row = MagicMock()
    row.__getitem__ = MagicMock(side_effect=lambda key: data[key])
    return row


def _make_mock_provider(model: str = "test-model", query_vector: list | None = None):
    provider = MagicMock()
    provider.model = model
    provider.embed_query = AsyncMock(return_value=query_vector or [0.1, 0.2, 0.3])
    return provider


@pytest.fixture
def mock_provider_and_asyncpg():
    with patch("app.owner.asyncpg.connect", new_callable=AsyncMock) as mock_connect, \
         patch("app.services.retriever.register_vector", new_callable=AsyncMock):

        mock_conn = make_owner_conn()
        mock_conn.fetch = AsyncMock(return_value=[_make_mock_row()])
        mock_connect.return_value = mock_conn

        provider = _make_mock_provider()
        yield provider, mock_conn


@pytest.mark.asyncio
async def test_search_bm25_mode_skips_embedding(mock_provider_and_asyncpg):
    provider, mock_conn = mock_provider_and_asyncpg
    service = RetrievalService(provider=provider, db_url="postgresql://test")

    results = await service.search("tagihan listrik PLN", top_k=5, search_mode="bm25", owner_id=OWNER)

    provider.embed_query.assert_not_called()
    assert len(results) == 1
    assert isinstance(results[0], SearchResult)


@pytest.mark.asyncio
async def test_search_bm25_mode_uses_or_joined_tsquery(mock_provider_and_asyncpg):
    provider, mock_conn = mock_provider_and_asyncpg
    service = RetrievalService(provider=provider, db_url="postgresql://test")

    await service.search("tagihan listrik PLN", top_k=5, search_mode="bm25", owner_id=OWNER)

    # First fetch call is the bm25 id-ranking query; second is the by-id fetch
    first_sql = mock_conn.fetch.call_args_list[0].args[0]
    first_params = mock_conn.fetch.call_args_list[0].args[1:]
    assert "to_tsquery" in first_sql
    assert "ts_rank" in first_sql
    # OR-joined tokens, not the raw natural-language sentence
    assert "tagihan | listrik | pln" in first_params


@pytest.mark.asyncio
async def test_search_hybrid_mode_merges_vector_and_bm25(mock_provider_and_asyncpg):
    provider, mock_conn = mock_provider_and_asyncpg
    # vector search returns id=1, bm25 id-ranking returns id=1, then fetch-by-ids returns rows
    mock_conn.fetch = AsyncMock(side_effect=[
        [_make_mock_row(transaction_id=1, similarity=0.9)],   # vector search
        [_make_mock_row(transaction_id=1)],                    # bm25 id ranking
        [_make_mock_row(transaction_id=1)],                    # fetch by merged ids
    ])
    service = RetrievalService(provider=provider, db_url="postgresql://test")

    results = await service.search("tagihan listrik PLN", top_k=5, search_mode="hybrid", owner_id=OWNER)

    provider.embed_query.assert_called_once()
    assert len(results) == 1
    assert results[0].transaction_id == 1


@pytest.mark.asyncio
async def test_search_hybrid_mode_returns_empty_when_no_matches(mock_provider_and_asyncpg):
    provider, mock_conn = mock_provider_and_asyncpg
    mock_conn.fetch = AsyncMock(side_effect=[
        [],   # vector search: no rows
        [],   # bm25: no rows
    ])
    service = RetrievalService(provider=provider, db_url="postgresql://test")

    results = await service.search("no match query", top_k=5, search_mode="hybrid", owner_id=OWNER)

    assert results == []


@pytest.mark.asyncio
async def test_search_default_mode_is_vector_unchanged(mock_provider_and_asyncpg):
    provider, mock_conn = mock_provider_and_asyncpg
    service = RetrievalService(provider=provider, db_url="postgresql://test")

    await service.search("food spending", top_k=5, owner_id=OWNER)

    sql = mock_conn.fetch.call_args.args[0]
    assert "transaction_embeddings" in sql
    assert "ts_rank" not in sql


@pytest.mark.asyncio
async def test_bm25_ids_with_a_query_of_only_punctuation_returns_nothing_without_querying():
    from unittest.mock import AsyncMock
    import uuid

    conn = AsyncMock()
    service = RetrievalService(provider=None, db_url="postgresql://test")

    ids = await service._search_bm25_ids(
        conn, "?!...", 5, None, None, None, None, owner_id=uuid.UUID(int=1),
    )

    assert ids == []
    conn.fetch.assert_not_awaited()
