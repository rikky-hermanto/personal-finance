"""PF-AI008 live check of /api/chat/advisor, only on the disposable PF-S08 harness.

Starts the AI service and the API against the harness, creates one throwaway user with made-up
transactions, then runs the two-turn conversation and the scenarios in
services/ai-service/evals/advisor_scenarios.json. Records each answer, the tool calls, tokens and
timing read back from Langfuse, and the API's own figures to grade the answers against.

Uses the configured LLM (billed) and sends the made-up data to it and to Langfuse.
It records; a person grades the answers.

    services/ai-service/.venv/Scripts/python.exe scripts/pf_ai008_advisor_live.py <harness-workdir> [--logs DIR]
"""

import argparse
import base64
import hashlib
import json
import os
import secrets
import subprocess
import sys
import time
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

from pf_s08_local_http_smoke import OWNED_TABLES, request, require
from pf_s15_ai_isolation import AI_DIR, REPO, free_port, is_fallback, post_json, wait_until

sys.path.insert(0, str(AI_DIR))
from app.config import settings  # noqa: E402  (reads services/ai-service/.env)
from app.providers.catalog import cost_usd  # noqa: E402

TOOL_NAMES = ("get_pyramid_scores", "get_cashflow_summary", "get_spending_by_category",
              "get_investment_summary")
EVIDENCE = REPO / "docs/mentor/resources/evidence/PF-AI008-advisor-live.json"

# Made-up data. November differs from the earlier months so a multi-month sum is easy to spot.
MONTHS = ("2026-08", "2026-09", "2026-10", "2026-11")
EARLIER = {"Food & Drinks": 3_000_000, "Household": 3_000_000, "Transport": 1_000_000,
           "Bill": 800_000, "Entertainment": 500_000}
LATEST = {"Food & Drinks": 4_200_000, "Household": 3_000_000, "Transport": 1_150_000,
          "Bill": 850_000, "Entertainment": 700_000}
SALARY, INVESTED = 15_000_000, 1_500_000


def rows(account_id: str) -> list[dict]:
    out = []
    for month in MONTHS:
        spending = LATEST if month == MONTHS[-1] else EARLIER
        entries = [("Salary", SALARY, "CR", "Income"), ("Mutual Fund", INVESTED, "DB", "Expense")]
        entries += [(category, amount, "DB", "Expense") for category, amount in spending.items()]
        for day, (category, amount, flow, kind) in enumerate(entries, start=2):
            out.append({"date": f"{month}-{day:02d}", "description": f"AI008 {category.upper()} {month}",
                        "remarks": "", "flow": flow, "type": kind, "category": category,
                        "amountIdr": str(amount), "currency": "IDR", "accountId": account_id,
                        "accountName": "AI008 Checking"})
    return out


def langfuse_get(path: str) -> dict:
    keys = f"{settings.langfuse_public_key}:{settings.langfuse_secret_key}"
    req = Request(settings.langfuse_host.rstrip("/") + path,
                  headers={"Authorization": "Basic " + base64.b64encode(keys.encode()).decode()})
    with urlopen(req, timeout=30) as response:
        return json.loads(response.read())


def observations_since(started: str) -> list[dict]:
    """Every span recorded since `started` (Langfuse v2; the old traces API was removed 2026-11-16)."""
    path = ("/api/public/v2/observations?fields=core,basic,usage,model,trace_context,metrics"
            f"&limit=1000&fromStartTime={quote(started)}")
    found, cursor = [], None
    while True:
        page = langfuse_get(path + (f"&cursor={quote(cursor)}" if cursor else ""))
        found += page["data"]
        cursor = (page.get("meta") or {}).get("cursor")
        if not cursor:
            return found


def summarize(trace_id: str, observations: list[dict], project_id: str) -> dict:
    observations = sorted(observations, key=lambda o: o["startTime"])
    calls = []
    for o in observations:
        if o.get("type") != "GENERATION":
            continue
        usage = o.get("usageDetails") or {}
        tokens_in, tokens_out = usage.get("input") or 0, usage.get("output") or 0
        model = o.get("model") or settings.ai_model
        price = cost_usd(model, tokens_in, tokens_out)
        calls.append({"model": model, "input_tokens": tokens_in, "output_tokens": tokens_out,
                      "list_price_usd": None if price is None else str(price),
                      "latency_seconds": o.get("latency")})
    return {"trace_url": f"{settings.langfuse_host.rstrip('/')}/project/{project_id}/traces/{trace_id}",
            "session_id": observations[0].get("sessionId"),
            "nodes": [o["name"] for o in observations if o.get("type") in ("AGENT", "TOOL")],
            "tool_calls": [o["name"] for o in observations if o.get("name") in TOOL_NAMES],
            "model_calls": calls}


def read_traces(report: dict, project_id: str) -> None:
    """Attach each turn's trace and the totals. Ingestion is eventually consistent, so wait
    until every turn has a finished graph span and two reads agree."""
    by_session: dict[str, list[dict]] = {}
    for turn in report["turns"]:
        by_session.setdefault(turn["session_id"], []).append(turn)
    deadline = time.monotonic() + 600
    previous, traces = None, {}
    while time.monotonic() < deadline:
        spans = observations_since(report["started_utc"])
        traces = {}
        for span in spans:
            if span.get("sessionId") in by_session:
                traces.setdefault(span["sessionId"], {}).setdefault(span["traceId"], []).append(span)
        finished = all(
            len(traces.get(session, {})) == len(turns)
            and all(any(o["name"] == "LangGraph" and o.get("endTime") for o in t)
                    for t in traces[session].values())
            for session, turns in by_session.items())
        shape = {session: sorted(map(len, found.values())) for session, found in traces.items()}
        if finished and shape == previous:
            break
        previous = shape
        time.sleep(15)
    else:
        print("warn: some traces were still incomplete after 10 minutes", flush=True)
    for session, turns in by_session.items():
        ordered = sorted(traces.get(session, {}).items(), key=lambda kv: min(o["startTime"] for o in kv[1]))
        for turn, (trace_id, spans) in zip(turns, ordered):
            turn["trace"] = summarize(trace_id, spans, project_id)
    calls = [c for t in report["turns"] for c in t.get("trace", {}).get("model_calls", [])]
    report["totals"] = {
        "turns": len(report["turns"]),
        "traced_turns": sum("trace" in t for t in report["turns"]),
        "model_calls": len(calls),
        "input_tokens": sum(c["input_tokens"] for c in calls),
        "output_tokens": sum(c["output_tokens"] for c in calls),
        "largest_output_tokens": max((c["output_tokens"] for c in calls), default=0),
        "list_price_usd": str(sum((Decimal(c["list_price_usd"] or 0) for c in calls), Decimal(0))),
    }


def stop_tree(process: subprocess.Popen) -> None:
    if os.name == "nt":  # `dotnet run` starts the API as a child that terminate() would orphan
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)], capture_output=True)
    else:
        process.terminate()


def main(args) -> None:
    harness = Path(args.harness)
    config = (harness / "supabase" / "config.toml").read_text(encoding="utf-8")
    require('project_id = "personal-finance-pf-s08-harness"' in config, "Not the disposable harness")
    status_env = subprocess.run(
        ["npx", "--no-install", "supabase", "status", "--workdir", str(harness), "-o", "env"],
        cwd=REPO, capture_output=True, text=True, check=True, shell=os.name == "nt").stdout
    values = {k: v.strip().strip('"') for k, v in
              (line.split("=", 1) for line in status_env.splitlines() if "=" in line)}
    base, anon, admin = values["API_URL"].rstrip("/"), values["ANON_KEY"], values["SERVICE_ROLE_KEY"]
    db_url = values["DB_URL"]
    require(base.endswith(":55421") and ":55422/" in db_url, "Status points outside the disposable harness")

    require(settings.langfuse_enabled and settings.langfuse_public_key and settings.langfuse_secret_key,
            "Langfuse is off: set LANGFUSE_ENABLED=true and both keys")
    project_id = langfuse_get("/api/public/projects")["data"][0]["id"]  # fails before any billed call
    observations_since(datetime.now(timezone.utc).isoformat())          # so does a changed read API

    signing_secret, internal_key = secrets.token_hex(32), secrets.token_hex(16)
    log_dir = Path(args.logs) if args.logs else None
    if log_dir:
        log_dir.mkdir(parents=True, exist_ok=True)

    def output(name: str):
        return open(log_dir / f"{name}.log", "w", encoding="utf-8") if log_dir else subprocess.DEVNULL

    run_id = uuid.uuid4().hex[:8]
    report = {"started_utc": datetime.now(timezone.utc).isoformat(), "provider": settings.ai_provider,
              "model": settings.ai_model, "data": "made-up transactions on the disposable PF-S08 harness",
              "path": "POST /api/chat/advisor (real .NET API, real AI service, real model and Langfuse)",
              "turns": []}

    def save() -> None:
        EVIDENCE.write_text(json.dumps(report, ensure_ascii=False, indent=2, default=str) + "\n",
                            encoding="utf-8")

    user_id, processes = None, []
    try:
        email = f"pf-ai008-{uuid.uuid4().hex}@example.invalid"
        password = uuid.uuid4().hex + "Aa1!"
        status, created = request(base, "/auth/v1/admin/users", admin, admin, "POST",
                                  {"email": email, "password": password, "email_confirm": True})
        require(status in (200, 201) and created and created.get("id"), "Admin provisioning failed")
        user_id = created["id"]
        status, session = request(base, "/auth/v1/token?grant_type=password", anon, anon, "POST",
                                  {"email": email, "password": password})
        require(status == 200 and session.get("access_token"), "Sign-in failed")
        token = session["access_token"]

        ai = f"http://127.0.0.1:{free_port()}"
        api = f"http://127.0.0.1:{free_port()}"
        ai_env = os.environ.copy()
        ai_env.update({
            "DATABASE_URL": db_url, "SUPABASE_URL": base, "SUPABASE_SERVICE_KEY": admin,
            "CASHFLOW_PILOT_ENABLED": "true", "AI_CHAT_ENABLED": "true", "AI_AGENTS_ENABLED": "true",
            "NET_API_BASE_URL": api, "PYTHONIOENCODING": "utf-8",
            "INTERNAL_API_KEY": internal_key, "OWNER_SIGNING_SECRET": signing_secret,
        })
        python = AI_DIR / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
        processes.append(subprocess.Popen(
            [str(python), "-m", "uvicorn", "app.main:app", "--port", ai.rsplit(":", 1)[1]],
            cwd=AI_DIR, env=ai_env, stdout=output("ai-service"), stderr=subprocess.STDOUT))

        api_env = os.environ.copy()
        api_env.update({
            "ASPNETCORE_URLS": api, "ASPNETCORE_ENVIRONMENT": "Development",
            "Supabase__Url": base, "Supabase__AnonKey": anon, "Supabase__ServiceRoleKey": admin,
            "Supabase__JwtValidationMode": "Jwks", "Supabase__JwtIssuer": base + "/auth/v1",
            "Supabase__JwtAudience": "authenticated",
            "CashflowPilot__Enabled": "true", "CashflowPilot__CheckedMutationsEnabled": "true",
            "AiService__BaseUrl": ai, "AiService__InternalApiKey": internal_key,
            "AiChat__Enabled": "true", "AiChat__AgentsEnabled": "true",
            "AiChat__OwnerSigningSecret": signing_secret,
        })
        processes.append(subprocess.Popen(
            ["dotnet", "run", "--no-build", "--no-launch-profile", "--project",
             str(REPO / "apps/api/src/PersonalFinance.Api/PersonalFinance.Api.csproj")],
            cwd=REPO, env=api_env, stdout=output("api"), stderr=subprocess.STDOUT))

        def ready() -> bool:
            require(all(p.poll() is None for p in processes), "A service exited before readiness")
            return (request(ai, "/health", anon, anon)[0] == 200
                    and request(api, "/api/journey/state", anon, anon)[0] == 401)
        wait_until(ready, "the AI service and API", timeout=180)

        # ── seed through the API, as the user ────────────────────────────────
        def call(path: str, method: str = "GET", payload=None):
            status, body = request(api, path, anon, token, method, payload)
            require(status == 200, f"{method} {path} returned HTTP {status}: {body}")
            return body

        institution = call("/api/accounts/institutions", "POST",
                           {"name": "AI008 Bank", "type": "bank", "country": "ID"})

        def account(name: str, kind: str, opening: int) -> str:
            return call("/api/accounts", "POST", {
                "institutionId": institution["id"], "name": name, "accountType": kind,
                "currency": "IDR", "openingBalance": opening, "openingDate": "2026-08-01"})["id"]

        checking = account("AI008 Checking", "checking", 1_000_000)
        account("AI008 Savings", "savings", 6_000_000)
        transactions = rows(checking)
        result = call("/api/transactions/submit", "POST", {
            "requestId": str(uuid.uuid4()), "transactions": transactions,
            "fileHash": hashlib.sha256(f"pf-ai008-{run_id}".encode()).hexdigest(),
            "fileName": "pf-ai008.csv"})
        require(result.get("insertedCount") == len(transactions), f"Import failed: {result}")
        call("/api/journey/recalculate", "POST")

        dashboard = call("/api/transactions/aggregated?months=1")
        report["ground_truth"] = {
            "latest_month": dashboard["currentMonth"],
            "top_categories": dashboard["topCategories"],
            "six_month_summary_the_old_tool_used": call("/api/transactions/aggregated")["summary"],
            "journey_state": call("/api/journey/state"),
            "net_worth": call("/api/networth/current"),
            "allocation": call("/api/networth/allocation"),
        }
        save()
        print("seeded; ground truth recorded", flush=True)

        # ── conversations ────────────────────────────────────────────────────
        smoke = [("smoke-1", "smoke", "Kondisi keuangan saya sekarang bagaimana?"),
                 ("smoke-2", "smoke", "Apa yang harus saya lakukan dulu untuk mencapai L3?")]
        scenarios = json.loads((AI_DIR / "evals/advisor_scenarios.json").read_text(encoding="utf-8"))
        planned = smoke + [(s["id"], s["session_id"] or s["id"], s["query"]) for s in scenarios]

        for label, conversation, query in planned:
            session_id = f"{conversation}-{run_id}"
            started = time.monotonic()
            status, reply = post_json(f"{api}/api/chat/advisor", {"query": query, "session_id": session_id},
                                      {"Authorization": f"Bearer {token}"})
            turn = {"id": label, "session_id": session_id, "query": query, "http_status": status,
                    "elapsed_seconds": round(time.monotonic() - started, 2),
                    "answer": reply.get("answer"), "steps_taken": reply.get("steps_taken")}
            turn["ok"] = status == 200 and bool(turn["answer"]) and not is_fallback(turn["answer"])
            report["turns"].append(turn)
            save()
            print(f"{label}: HTTP {status}, ok={turn['ok']}, {turn['elapsed_seconds']}s", flush=True)
            if label == "smoke-1" and not turn["ok"]:
                report["outcome"] = "stopped: the first turn failed, so no further billed calls"
                break

        # ── what Langfuse recorded ───────────────────────────────────────────
        read_traces(report, project_id)
        report.setdefault("outcome", "completed; answers still need grading")
        save()
        print(json.dumps(report["totals"]), flush=True)
        print(f"Evidence: {EVIDENCE}", flush=True)
    finally:
        for process in processes:
            stop_tree(process)
        if user_id:
            for table in OWNED_TABLES:
                request(base, f"/rest/v1/{table}?user_id=eq.{user_id}", admin, admin, "DELETE")
            request(base, f"/auth/v1/admin/users/{user_id}", admin, admin, "DELETE")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("harness")
    parser.add_argument("--logs", help="write AI service and API output here")
    try:
        main(parser.parse_args())
    except AssertionError as failure:
        print(f"FAIL: {failure}")
        sys.exit(1)
