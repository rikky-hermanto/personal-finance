"""One live call per service capability for the configured vendor. Costs well under a cent.

Usage: PYTHONPATH=. python scripts/smoke_provider.py
Made-up data only: never put real statement text here.
"""
import asyncio

from app.config import settings
from app.providers.factory import ProviderFactory

SCHEMA = {"type": "object", "properties": {"answer": {"type": "string"}}, "required": ["answer"]}


async def main() -> None:
    provider = ProviderFactory.create(settings)
    print("vendor:", settings.ai_provider, "| model:", settings.ai_model)
    print("generate_json:", await provider.generate_json("Answer briefly.", "What is 2+2?", SCHEMA))
    print("extract_structured:", await provider.extract_structured("Extract the value.", "answer: 4", SCHEMA))
    print("stream_generate:", "".join([t async for t in provider.stream_generate("Answer briefly.", "Say hello.")]))


asyncio.run(main())
