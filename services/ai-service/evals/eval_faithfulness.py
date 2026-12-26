"""RAGAS faithfulness on /ask answers: is every claim grounded in the retrieved context?

    PYTHONPATH=. python evals/eval_faithfulness.py
Requires OPENAI_API_KEY (judge model) — a different model than the generator avoids
self-preference bias (see Chapter 2's LLM-as-judge material).
"""
import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from langchain_openai import ChatOpenAI
from ragas import SingleTurnSample
from ragas.llms import LangchainLLMWrapper
from ragas.metrics import Faithfulness

from app.config import settings
from app.models import AskRequest, AskResponse
from app.providers.base import LlmProvider
from app.providers.embedding_factory import create_embedding_provider
from app.providers.factory import ProviderFactory
from app.services.aggregator import AggregationService
from app.services.answerer import AnswerService
from app.services.query_planner import QueryPlanner
from app.services.reranker import RerankerService
from app.services.retriever import RetrievalService
from evals.owner import load_categories, resolve_owner_id

QUESTIONS_FILE = Path(__file__).parent / "ask_questions.json"


class RecordingProvider:
    """Keeps the last prompt, so the judge sees exactly what the answer was written from."""

    def __init__(self, provider: LlmProvider) -> None:
        self._provider = provider
        self.last_user_prompt = ""

    async def generate_json(self, system_prompt: str, user_prompt: str, *args, **kwargs) -> dict:
        self.last_user_prompt = user_prompt
        return await self._provider.generate_json(system_prompt, user_prompt, *args, **kwargs)

    def judge_context(self) -> list[str]:
        """The rows plus the SQL total, filters and sort order, without the question."""
        return [self.last_user_prompt.rsplit("\n\nQuestion:", 1)[0]]


def is_refusal(response: AskResponse) -> bool:
    """A no-data answer makes no claims. One that states an amount is not a refusal."""
    return not response.confident and not response.citations and "Rp" not in response.answer


async def run() -> None:
    questions = json.loads(QUESTIONS_FILE.read_text(encoding="utf-8"))

    owner_id = await resolve_owner_id(settings.database_url)
    categories = await load_categories(settings.database_url, owner_id)
    embed_provider = create_embedding_provider(settings)
    provider = ProviderFactory.create(settings)
    narrator = RecordingProvider(provider)
    answerer = AnswerService(
        retriever=RetrievalService(provider=embed_provider, db_url=settings.database_url),
        reranker=RerankerService(),
        provider=narrator,
        planner=QueryPlanner(provider=provider),
        aggregator=AggregationService(db_url=settings.database_url),
    )

    # Pass the key explicitly from settings (loaded from .env) rather than relying
    # on it being exported to the process environment — the app reads .env via
    # pydantic-settings, but ChatOpenAI only checks os.environ by default.
    judge = LangchainLLMWrapper(
        ChatOpenAI(model="gpt-4o-mini", temperature=0.0, api_key=settings.openai_api_key)
    )
    metric = Faithfulness(llm=judge)

    scores = []
    for q in questions:
        request = AskRequest(
            query=q["query"],
            date_from=q.get("date_from"), date_to=q.get("date_to"),
        )
        response = await answerer.ask(request, owner_id=owner_id, categories=categories)

        # A correct no-data refusal makes zero factual claims, so it is vacuously
        # faithful — RAGAS Faithfulness returns 0/NaN on empty context, which would
        # unfairly sink the mean. Score it 1.0 (no unsupported claims) and flag it,
        # matching the hand-rolled eval's semantics. Q5 (the 2031 adversarial) SHOULD
        # land here; a confident number there is the regression to watch.
        if is_refusal(response):
            scores.append(1.0)
            print(f"{q['query'][:60]:<62} faithfulness=1.00  [refusal — no claims]")
            continue

        sample = SingleTurnSample(
            user_input=q["query"],
            response=response.answer,
            retrieved_contexts=narrator.judge_context(),
        )
        score = await metric.single_turn_ascore(sample)
        scores.append(score)
        print(f"{q['query'][:60]:<62} faithfulness={score:.2f}  confident={response.confident}")

    print(f"\nMean faithfulness: {sum(scores) / len(scores):.3f}   (target >= 0.80)")


if __name__ == "__main__":
    asyncio.run(run())
