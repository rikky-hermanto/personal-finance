"""Smoke test: run the categorizer agent on 5 hand-picked transactions.

Usage:
    cd services/ai-service && PYTHONPATH=. python scripts/test_agent.py [--pace SECONDS]

Use --pace 65 on a Gemini free-tier key (5 requests/minute; one agent run burns 3-4).

Requires the AI service running on port 8000 with AI_AGENTS_ENABLED=true.
Since PF-S15 the endpoint is owner-scoped: the script signs a 60-second owner
token with OWNER_SIGNING_SECRET and sends INTERNAL_API_KEY (both read from .env).
The owner is PF_OWNER_ID if set, else the single user_id found in `transactions`.
Prints: description | category | confidence | reasoning (truncated) | tool count

A row passes when the category matches, the agent called at least one tool, and it
finished by itself. A run cut off at the step limit stops the script, so a looping
agent does not keep spending quota. Exit code is 0 only when every row passes.
The repeated-tool-failure case needs a fake model: tests/test_categorizer_agent.py.
"""
import argparse
import asyncio
import hashlib
import hmac
import sys
import time

import httpx

from app.config import settings
from evals.owner import resolve_owner_id

# Each fixture carries the category you expect. "Non-null category" is not a
# quality bar — five "Other"s would pass it. `expected` values below were
# checked against `SELECT DISTINCT category FROM transactions` on the local
# dev DB (47 categories on 2026-12-19).
TEST_TRANSACTIONS = [
    {"description": "Monthly salary payment", "wallet": "BCA",
     "amount_idr": 8000000, "expected": "Salary"},
    {"description": "Electricity bill payment", "wallet": "BCA",
     "amount_idr": 300000, "expected": "Electricity"},
    {"description": "Food and drinks purchase", "wallet": "BCA",
     "amount_idr": 500000, "expected": "Food"},
    {"description": "KTA installment payment", "wallet": "BCA",
     "amount_idr": 1150000, "expected": "Loan Repayment"},
    {"description": "Emergency fund transfer", "wallet": "BCA",
     "amount_idr": 700000, "expected": "Emergency Fund"},
]

URL = "http://localhost:8000/categorize-agent"


def auth_headers(owner_id: str) -> dict[str, str]:
    # Format verified by app/owner.py::_verify_owner_token; tokens expire in 60s,
    # so sign a fresh one per request.
    ts = str(int(time.time()))
    sig = hmac.new(settings.owner_signing_secret.encode(),
                   f"{owner_id}.{ts}".encode(), hashlib.sha256).hexdigest()
    return {"X-Internal-Api-Key": settings.internal_api_key,
            "X-Pf-Owner-Token": f"{owner_id}.{ts}.{sig}"}


# Deliberately SHORT relative to how long a rate-limited request can actually
# take: smolagents retries a rate-limited call internally (3 attempts,
# exponential backoff — 60s/120s/240s-ish with jitter) before ever raising, so
# a real 429 can take several minutes to surface as the endpoint's 502. This
# timeout exists purely as a fast-fail circuit breaker for the SCRIPT — a
# healthy run finishes in ~5-15s, so 30s comfortably covers a normal call and
# still fails fast on an unhealthy one instead of hanging for minutes per
# transaction. The real error detail is on the server side either way; see
# app/agents/tools & app/agents/categorizer_agent.py for how it's classified.
REQUEST_TIMEOUT_S = 30.0


async def main(pace: float) -> int:
    passed = 0
    owner_id = str(await resolve_owner_id(settings.database_url))
    async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT_S) as client:
        for i, tx in enumerate(TEST_TRANSACTIONS):
            if i > 0 and pace:
                print(f"\n(waiting {pace:.0f}s to stay under the provider's rate limit...)")
                await asyncio.sleep(pace)
            payload = {k: v for k, v in tx.items() if k != "expected"}
            t0 = time.perf_counter()

            try:
                resp = await client.post(URL, json=payload, headers=auth_headers(owner_id))
                resp.raise_for_status()
            except httpx.TimeoutException:
                elapsed = time.perf_counter() - t0
                print(f"\n{'-' * 70}")
                print(f"  Description : {tx['description']}")
                print(f"  TIMED OUT after {elapsed:.0f}s (client cutoff={REQUEST_TIMEOUT_S:.0f}s).")
                print(f"  This is NOT a bug in the endpoint or the script — a healthy run finishes")
                print(f"  in ~5-15s. A timeout this early means the AI service is still retrying")
                print(f"  against a rate-limited/unreachable LLM provider in the background")
                print(f"  (smolagents retries up to 3x with growing backoff before giving up).")
                print(f"  Check the AI service's own terminal for 'RateLimitError' / '429' / 'RESOURCE_EXHAUSTED'.")
                print(f"\nStopping — remaining transactions would hit the same wall.")
                break
            except httpx.HTTPStatusError as exc:
                elapsed = time.perf_counter() - t0
                detail = exc.response.text
                print(f"\n{'-' * 70}")
                print(f"  Description : {tx['description']}")
                print(f"  HTTP {exc.response.status_code} after {elapsed:.1f}s: {detail}")
                if "llm_rate_limited" in detail:
                    print(f"  -> Provider rate limit exhausted (see server log). Not a code bug.")
                    print(f"\nStopping — remaining transactions would hit the same wall.")
                    break
                print(f"  -> Unexpected server error — worth investigating (not a rate limit).")
                continue

            elapsed = time.perf_counter() - t0
            r = resp.json()

            ok = (r["category"] == tx["expected"] and r["tool_calls_count"] >= 1
                  and not r["hit_step_limit"])
            passed += ok
            print(f"\n{'-' * 70}")
            print(f"  Description : {tx['description']}")
            print(f"  Expected    : {tx['expected']}")
            print(f"  Got         : {r['category']}  {'OK' if ok else 'FAIL'}"
                  f"  (confidence={r['confidence']:.2f})")
            print(f"  Reasoning   : {r['reasoning'][:120]}...")
            print(f"  Tool calls  : {r['tool_calls_count']}    Latency: {elapsed:.2f}s")
            if r["hit_step_limit"]:
                print("  STUCK: the agent hit its step limit and the answer was forced.")
                print("\nStopping - fix the loop before spending more quota.")
                break

    print(f"\n{'=' * 70}\n  {passed}/{len(TEST_TRANSACTIONS)} passed")
    return 0 if passed == len(TEST_TRANSACTIONS) else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Categorizer agent smoke test")
    parser.add_argument("--pace", type=float, default=0.0, help="Seconds to wait between transactions")
    sys.exit(asyncio.run(main(parser.parse_args().pace)))
