---
id: PF-159
size: L
sensitive: [secrets, auth]
rework: 0
recommended:
  model: opus
  effort: high
---

# PF-159 — MicroPod hosting: gate trial first, then the interview demo

> **GitHub Issue:** (to create: `[PF-159] MicroPod hosting gate trial and demo deployment`)
> **Status:** To Do
> **Started:** 2026-11-28
> **Planned from branch:** main
> **Depends on:** nothing any more. PR #130 (PF-156 Phase 1), which Phase 3 needs, is merged.
> **Sensitive:** security (secrets on an unverified vendor, public exposure), auth (registry pull token, Supabase Auth settings). Never paste a key, token, password or connection string into a repo file or chat.
> **Board objective:** Find out safely whether a cheap Indonesian host can run the interview demo, and move the demo there only if it passes six checks.

## Objective

Pre-trial evaluation: [deployment-micropod-evaluation.md](../../docs/deployment/deployment-micropod-evaluation.md).

MicroPod ([micropod.id](https://micropod.id/)) advertises always-on containers in Indonesia from Rp10.000 a month, which would remove the cold start of Cloud Run. Nothing about it is verified: no documentation, terms or reviews were found. This ticket first tests the platform with a throwaway probe container that holds only dummy values, then deploys the API and AI service there only if all six gates pass. The frontend stays on Vercel and the database on Supabase Cloud Free in Singapore. If the gate does not pass, the demo goes to Cloud Run through [PF-156](../in-progress/PF-156-deploy-bundle-a-auto-deploy-todo.md) Phase 2.

## What is known, and how well

| Statement | Source, checked 2026-11-28 | Status |
|-----------|----------------------------|--------|
| Plans: Starter Rp10.000 (1 vCPU, 1 GB RAM, 2 GB storage), Standard Rp20.000 (2/2/4), Pro Rp40.000 (4/4/8), per month, billed hourly from a prepaid balance | MicroPod homepage | Vendor claim |
| "vCPU Dedicated", "Bandwidth IIX", custom Docker or container image, free HTTPS and custom domain, persistent volumes, snapshots, web terminal | MicroPod homepage and FAQ | Vendor claim |
| Servers in Jakarta and Yogyakarta. One section also says Jakarta and Singapore | MicroPod homepage and FAQ | Vendor claim, inconsistent |
| Top-up by QRIS, virtual account or GoPay through Midtrans | MicroPod FAQ | Vendor claim |
| Private registry, env vars, secrets, private networking, deploy API, terms, privacy policy, legal entity, SLA | Not found on the homepage or footer | Unknown, tested by the gate |
| PF-156 Phase 1 (closed `/mcp`, `/health/live`, OTel switch, model baked into the image) is merged through PR #130 | `gh` | Verified |
| Every `Deploy` workflow run so far was skipped, so Bundle A has not been deployed by it | `gh run list` | Verified |
| The API already rate-limits AI routes per user (PF-157, `AiRateLimit:*`) | `Extensions/AiRateLimiting.cs` on `main` | Verified |
| The AI service connects to the database during startup, so it cannot boot without a real connection string | `app/main.py` lifespan | Verified |

## Acceptance Criteria

Gate (always):

- [ ] Against two local containers, the checker reports six `PASS` lines. When probe A is limited to one CPU, G5 reports `FAIL`.
- [ ] No real secret, real bank data or reused API key reaches MicroPod before the gate passes. The probe gets only random dummy values.
- [ ] [micropod-trial-results.md](../../docs/deployment/micropod-trial-results.md) holds the output of three runs, every manual item, and a dated GO or NO-GO decision.
- [ ] On NO-GO: both probe pods are deleted, the pull token is revoked, and PF-156 Phase 2 is named as the next step. The ticket then closes.

Demo (only on GO):

- [ ] The Vercel site loads, the demo account signs in, and Journey, Cashflow, Assets and Investment show synthetic data.
- [ ] A CSV import, a PDF upload and one streaming chat answer work end to end.
- [ ] The AI service has no public address.
- [ ] `GET <api>/health/live` returns 200, and `GET <api>/health` shows Database and AI Service as Healthy.
- [ ] Public signup on the demo Supabase project is rejected.
- [ ] No secret is in the repo or in an image layer.
- [ ] [micropod-demo-runbook.md](../../docs/deployment/micropod-demo-runbook.md) covers the pre-interview check, update, rollback and teardown.

## Approach

Gate first, with a probe. A small standard-library Python container answers the technical questions without holding anything valuable, and a checker script turns its answers into `PASS`, `FAIL` or `NOT_EVALUATED`. Something that was not measured never counts as a pass. The real deployment then reuses the PF-156 images unchanged, so Cloud Run stays a drop-in fallback. [deploy.yml](../../.github/workflows/deploy.yml) is not touched and stays inactive. Out of scope: automatic deploy to MicroPod, Grafana Cloud, Langfuse, agents, a custom domain, and the caching work in PF-AI012.

Two other approaches were rejected. Deploying the real app straight away would hand database and signing secrets to a vendor before anything about it is proven. Finishing Cloud Run first and adding MicroPod later is the shortest way to *a* demo, but it leaves the MicroPod question unanswered. It remains the fallback.

## The six gates

| Gate | Checked by `gate_check.py` | Manual items | If not passed |
|------|----------------------------|--------------|---------------|
| G1 Image, env, secret, port | A plain value, a secret (compared by hash) and port 7208 arrive unchanged | M1 | **Stop the trial** |
| G2 Private network | Probe A reaches probe B by its internal address 10 times out of 10, and B has no public answer | M2 | **Stop the trial** |
| G3 Streaming and long requests | 10 server-sent events arrive one per second, and a 120-second request survives | none | Finish the trial, then fall back |
| G4 Latency | p95 within 60 ms (pooler TCP), 500 ms (Supabase HTTPS) and 1500 ms (Gemini HTTPS), with no failed sample | M3 | Finish, then fall back |
| G5 Resources | x86_64, memory limit at least 90% of the plan, 70% of it can be written, and 2 workers do at least 1.4 times the work of 1 | M3, M4 | Finish, then fall back |
| G6 Operations | The pod restarts by itself after a crash | M5 to M10 | Finish, then fall back |

The limits are engineering judgment, set before any measurement and adjustable by the owner. If one is changed after seeing a failing result, write the old value, the new value and the reason in the results file.

## Affected Files

| File | Change |
|------|--------|
| `deploy/micropod/probe/probe.py` | Create: probe server |
| `deploy/micropod/probe/Dockerfile` | Create: probe image |
| `deploy/micropod/gate_check.py` | Create: gate checker |
| `deploy/micropod/test_gate_check.py` | Create: tests for the verdict logic |
| `docs/deployment/micropod-trial-results.md` | Create: results and decision record |
| `deploy/micropod/api.env.example`, `deploy/micropod/ai.env.example` | Create: env templates with blank secrets |
| `deploy/micropod/test_env_templates.py` | Create: templates stay blank and safe |
| `deploy/micropod/push-images.sh` | Create: build, check and push both images |
| `.gitignore` | Edit: ignore filled env files under `deploy/` |
| `docs/deployment/micropod-demo-runbook.md` | Create: operate and tear down the demo |
| `docs/deployment/deployment-micropod-evaluation.md` | Edit: decision, measured numbers and plan choice |
| `docs/deployment/deployment-comparison.md` | Edit: MicroPod result and measured numbers |
| `docs/INDEX.md` | Edit: link the two new documents |

No application code changes in this ticket.

---

## TODO

## Phase 1 — Build the gate toolkit (repo only, about half a day)

### [ ] STEP 1 — Write the probe server and its image

Create `deploy/micropod/probe/probe.py`:

```python
"""PF-159 probe: a throwaway container that measures a hosting platform before real secrets go there.

Standard library only. It never fetches a URL that a caller supplies: every outbound target comes
from environment variables. Every route except /health needs X-Probe-Key, and an unset PROBE_KEY
keeps those routes closed.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import math
import multiprocessing
import os
import platform
import shutil
import socket
import time
import urllib.error
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

PORT = int(os.environ.get("PROBE_PORT", "7208"))
BOOT_ID = uuid.uuid4().hex


def parse_targets(raw: str) -> dict[str, str]:
    """'label=value,label=value' -> {label: value}."""
    pairs = (item.split("=", 1) for item in raw.split(",") if "=" in item)
    return {label.strip(): value.strip() for label, value in pairs}


def summarize(samples: list[float], failures: int) -> dict:
    if not samples:
        return {"samples": 0, "failures": failures, "p50_ms": None, "p95_ms": None}
    ordered = sorted(samples)

    def percentile(q: float) -> float:
        return round(ordered[max(0, math.ceil(q * len(ordered)) - 1)], 1)

    return {"samples": len(ordered), "failures": failures,
            "p50_ms": percentile(0.50), "p95_ms": percentile(0.95)}


def tcp_connect_ms(host: str, port: int) -> float:
    started = time.perf_counter()
    with socket.create_connection((host, port), timeout=5):
        pass
    return (time.perf_counter() - started) * 1000


def https_get_ms(url: str) -> tuple[float, int]:
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(url, timeout=10) as response:
            response.read(1)
            status = response.status
    except urllib.error.HTTPError as error:  # 401/403 still proves the round trip
        status = error.code
    return (time.perf_counter() - started) * 1000, status


def measure(call, count: int) -> dict:
    samples: list[float] = []
    failures = 0
    status = None
    for _ in range(count):
        try:
            result = call()
        except OSError:  # URLError, timeouts and refused connections are all OSError
            failures += 1
            continue
        if isinstance(result, tuple):
            result, status = result
        samples.append(result)
    summary = summarize(samples, failures)
    if status is not None:
        summary["last_status"] = status
    return summary


def network_report() -> dict:
    report = {}
    for label, address in parse_targets(os.environ.get("PROBE_TCP_TARGETS", "")).items():
        host, port = address.rsplit(":", 1)
        report[label] = measure(lambda: tcp_connect_ms(host, int(port)), 20)
    for label, url in parse_targets(os.environ.get("PROBE_HTTPS_TARGETS", "")).items():
        report[label] = measure(lambda: https_get_ms(url), 10)
    return report


def peer_report() -> dict:
    base = os.environ.get("PROBE_PEER_URL", "").rstrip("/")
    if not base:
        return {"configured": False}
    summary = measure(lambda: https_get_ms(base + "/health"), 10)
    return {"configured": True, **summary}


def _burn(start_at: float, seconds: float) -> int:
    """Count hash blocks inside a shared wall-clock window, so a late worker scores less, not more."""
    while time.time() < start_at:
        time.sleep(0.01)
    payload = b"x" * 4096
    blocks = 0
    while time.time() < start_at + seconds:
        for _ in range(200):
            hashlib.sha256(payload).digest()
        blocks += 1
    return blocks


def cpu_speedup(workers: int, seconds: float = 3.0) -> float | None:
    """Throughput of `workers` processes relative to one. None when the benchmark cannot run."""
    context = multiprocessing.get_context("spawn")
    try:
        with context.Pool(1) as pool:
            single = pool.apply_async(_burn, (time.time() + 3, seconds)).get(timeout=45)
        with context.Pool(workers) as pool:
            start_at = time.time() + 5
            parallel = sum(pool.starmap_async(_burn, [(start_at, seconds)] * workers).get(timeout=45))
    except multiprocessing.TimeoutError:
        return None  # never hang the request: the checker reports this as not evaluated
    return round(parallel / single, 2) if single else None


def allocate(megabytes: int) -> int:
    """Write every page, so the platform's real memory limit is hit rather than a lazy reservation."""
    held = [b"x" * (10 * 1024 * 1024) for _ in range(megabytes // 10)]
    allocated = len(held) * 10
    del held
    return allocated


def read_text(path: str) -> str | None:
    try:
        with open(path, encoding="ascii") as handle:
            return handle.read().strip()
    except OSError:
        return None


def resource_report(workers: int, megabytes: int) -> dict:
    disk = shutil.disk_usage("/")
    return {
        "machine": platform.machine(),
        "cpu_count": os.cpu_count(),
        "cgroup_cpu_max": read_text("/sys/fs/cgroup/cpu.max"),
        "cgroup_memory_max": read_text("/sys/fs/cgroup/memory.max"),
        "disk_total_mb": disk.total // 1_048_576,
        "disk_free_mb": disk.free // 1_048_576,
        "workers": workers,
        "speedup": cpu_speedup(workers),
        "requested_mb": megabytes,
        "allocated_mb": allocate(megabytes),
    }


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # chunked SSE, the same framing uvicorn uses

    def log_message(self, format: str, *args) -> None:  # path and status only, never headers
        print(f"probe boot={BOOT_ID[:8]} {format % args}", flush=True)

    def send_json(self, status: int, body: dict) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def authorized(self) -> bool:
        expected = os.environ.get("PROBE_KEY", "")
        supplied = self.headers.get("X-Probe-Key", "")
        return bool(expected) and hmac.compare_digest(supplied.encode(), expected.encode())

    def number(self, query: dict, name: str, default: int, low: int, high: int) -> int:
        try:
            value = int(query.get(name, [default])[0])
        except ValueError:
            value = default
        return min(high, max(low, value))

    def do_GET(self) -> None:
        url = urlsplit(self.path)
        query = parse_qs(url.query)
        if url.path == "/health":
            self.send_json(200, {"status": "ok", "boot": BOOT_ID})
        elif not self.authorized():
            self.send_json(401, {"detail": "probe key required"})
        elif url.path == "/env":
            secret = os.environ.get("PROBE_SECRET")
            self.send_json(200, {
                "plain": os.environ.get("PROBE_PLAIN"),
                "secret_sha256": hashlib.sha256(secret.encode()).hexdigest() if secret else None,
                "port": PORT,
            })
        elif url.path == "/sse":
            self.stream(self.number(query, "count", 10, 1, 120))
        elif url.path == "/slow":
            seconds = self.number(query, "seconds", 120, 0, 300)
            time.sleep(seconds)
            self.send_json(200, {"slept": seconds})
        elif url.path == "/net":
            self.send_json(200, network_report())
        elif url.path == "/peer":
            self.send_json(200, peer_report())
        elif url.path == "/resources":
            self.send_json(200, resource_report(
                self.number(query, "workers", 2, 1, 32), self.number(query, "mb", 0, 0, 16384)))
        elif url.path == "/crash":
            self.send_json(200, {"detail": "exiting"})
            self.wfile.flush()
            os._exit(1)  # the platform's restart policy is what is under test
        else:
            self.send_json(404, {"detail": "not found"})

    def stream(self, count: int) -> None:
        self.send_response(200)
        for name, value in (("Content-Type", "text/event-stream"), ("Cache-Control", "no-store"),
                            ("X-Accel-Buffering", "no"), ("Transfer-Encoding", "chunked"),
                            ("Connection", "close")):
            self.send_header(name, value)
        self.end_headers()
        for index in range(count):
            data = f"data: {index}\n\n".encode()
            self.wfile.write(f"{len(data):X}\r\n".encode() + data + b"\r\n")
            self.wfile.flush()
            if index < count - 1:
                time.sleep(1)
        self.wfile.write(b"0\r\n\r\n")
        self.close_connection = True


if __name__ == "__main__":
    print(f"probe-started boot={BOOT_ID} port={PORT}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
```

Create `deploy/micropod/probe/Dockerfile`:

```dockerfile
FROM python:3.12-slim
WORKDIR /probe
COPY probe.py .
ENV PROBE_PORT=7208
EXPOSE 7208
USER 65534
CMD ["python", "-u", "probe.py"]
```

> **Why:** The probe answers the platform questions while holding nothing worth stealing. It is public on an unknown host, so it fetches only targets set in its env (no caller-supplied URLs), and every route except `/health` needs a key. Port 7208 is the API's real port.
> **Check:** `docker build -t pf-probe deploy/micropod/probe` succeeds.

---

### [ ] STEP 2 — Write the gate checker and its tests

Create `deploy/micropod/gate_check.py`:

```python
"""PF-159 gate checker: calls the probe and judges the measurable half of the six MicroPod gates.

A gate is PASS only when something was measured and met its limit. Anything that could not be
measured is NOT_EVALUATED, never PASS. Exit code: 0 all PASS, 1 any FAIL, 2 otherwise.
Reads PROBE_KEY and PROBE_SECRET from the environment, so neither lands in shell history.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import statistics
import sys
import time
import urllib.error
import urllib.request

PASS, FAIL, NOT_EVALUATED = "PASS", "FAIL", "NOT_EVALUATED"

# PF-159 engineering limits, owner-adjustable. Not financial constants.
SSE_EVENTS = 10
SSE_FIRST_EVENT_MAX_S = 3.0
SSE_MAX_GAP_S = 2.5
SSE_MIN_MEDIAN_GAP_S = 0.5
SLOW_SECONDS = 120  # the API gives PDF extraction 2 minutes (LlmExtractionClient in Program.cs)
LATENCY_P95_MAX_MS = {"pooler": 60, "supabase": 500, "gemini": 1500}
RAM_LIMIT_MIN_RATIO = 0.9
ALLOC_RATIO = 0.7
SPEEDUP_PER_VCPU = 0.7


def combine(statuses: list[str]) -> str:
    if FAIL in statuses:
        return FAIL
    if not statuses or NOT_EVALUATED in statuses:
        return NOT_EVALUATED
    return PASS


def judge_env(payload: dict, plain: str, secret: str, port: int) -> tuple[str, str]:
    if not secret:
        return NOT_EVALUATED, "PROBE_SECRET is not set on this machine"
    problems = []
    if payload.get("plain") != plain:
        problems.append("plain env var did not arrive")
    if payload.get("secret_sha256") != hashlib.sha256(secret.encode()).hexdigest():
        problems.append("secret did not arrive unchanged")
    if payload.get("port") != port:
        problems.append(f"port is {payload.get('port')}, expected {port}")
    return (FAIL, "; ".join(problems)) if problems else (PASS, "env, secret and port match")


def judge_peer(payload: dict) -> tuple[str, str]:
    if not payload.get("configured"):
        return NOT_EVALUATED, "PROBE_PEER_URL is not set on the probe"
    ok = payload.get("failures") == 0 and payload.get("last_status") == 200
    return (PASS if ok else FAIL), f"internal call: {payload}"


def judge_sse(arrivals: list[float], expected: int) -> tuple[str, str]:
    if len(arrivals) < expected:
        return FAIL, f"got {len(arrivals)} of {expected} events"
    gaps = [later - earlier for earlier, later in zip(arrivals, arrivals[1:])]
    detail = f"first {arrivals[0]:.2f}s, median gap {statistics.median(gaps):.2f}s, max gap {max(gaps):.2f}s"
    streaming = (arrivals[0] <= SSE_FIRST_EVENT_MAX_S and max(gaps) <= SSE_MAX_GAP_S
                 and statistics.median(gaps) >= SSE_MIN_MEDIAN_GAP_S)
    return (PASS if streaming else FAIL), detail


def judge_latency(payload: dict) -> tuple[str, str]:
    statuses, notes = [], []
    for label, limit in LATENCY_P95_MAX_MS.items():
        result = payload.get(label)
        if not result:
            statuses.append(NOT_EVALUATED)
            notes.append(f"{label}: no target configured")
            continue
        ok = result.get("failures") == 0 and result.get("p95_ms") is not None and result["p95_ms"] <= limit
        statuses.append(PASS if ok else FAIL)
        notes.append(f"{label}: p95 {result.get('p95_ms')} ms (limit {limit}), failures {result.get('failures')}")
    return combine(statuses), "; ".join(notes)


def judge_resources(payload: dict, vcpu: int, ram_mb: int) -> tuple[str, str]:
    statuses, notes = [], []
    machine = str(payload.get("machine", "")).lower()
    statuses.append(PASS if machine in ("x86_64", "amd64") else FAIL)
    notes.append(f"arch {machine}")

    raw_limit = payload.get("cgroup_memory_max")
    if raw_limit and raw_limit.isdigit():
        limit_mb = int(raw_limit) // 1_048_576
        statuses.append(PASS if limit_mb >= ram_mb * RAM_LIMIT_MIN_RATIO else FAIL)
        notes.append(f"memory limit {limit_mb} MB (plan {ram_mb})")
    else:
        statuses.append(NOT_EVALUATED)
        notes.append("memory limit not visible")

    wanted = int(ram_mb * ALLOC_RATIO) // 10 * 10
    statuses.append(PASS if payload.get("allocated_mb", 0) >= wanted else FAIL)
    notes.append(f"allocated {payload.get('allocated_mb')} MB (need {wanted})")

    if vcpu < 2 or payload.get("workers") != vcpu:
        statuses.append(NOT_EVALUATED)
        notes.append("parallel speedup needs a plan with at least 2 vCPU")
    elif payload.get("speedup") is None:
        statuses.append(NOT_EVALUATED)
        notes.append("CPU benchmark did not finish")
    else:
        needed = round(vcpu * SPEEDUP_PER_VCPU, 2)
        statuses.append(PASS if payload["speedup"] >= needed else FAIL)
        notes.append(f"speedup {payload['speedup']}x with {vcpu} workers (need {needed}x)")
    return combine(statuses), "; ".join(notes)


def open_url(url: str, key: str | None, timeout: float):
    request = urllib.request.Request(url, headers={"X-Probe-Key": key} if key else {})
    return urllib.request.urlopen(request, timeout=timeout)


def get_json(url: str, key: str | None = None, timeout: float = 60) -> dict:
    with open_url(url, key, timeout) as response:
        return json.load(response)


def read_sse(url: str, key: str) -> list[float]:
    started = time.monotonic()
    arrivals = []
    with open_url(url, key, 60) as response:
        while line := response.readline():
            if line.startswith(b"data:"):
                arrivals.append(time.monotonic() - started)
    return arrivals


def check_stream(base: str, key: str, slow_seconds: int) -> tuple[str, str]:
    try:
        status, detail = judge_sse(read_sse(f"{base}/sse?count={SSE_EVENTS}", key), SSE_EVENTS)
        get_json(f"{base}/slow?seconds={slow_seconds}", key, slow_seconds + 30)
    except (OSError, ValueError) as error:  # a cut stream or request is the failure being measured
        return FAIL, f"stream or long request broke: {error}"
    return status, f"{detail}; {slow_seconds}s request survived"


def check_private(base: str, key: str, public_url: str | None, no_public_url: bool) -> tuple[str, str]:
    status, detail = judge_peer(get_json(f"{base}/peer", key))
    if public_url:
        try:
            get_json(public_url.rstrip("/") + "/health", timeout=10)
        except (OSError, ValueError) as error:
            return status, f"{detail}; public URL refused ({error})"
        return FAIL, f"{detail}; the peer ALSO answers on its public URL"
    if no_public_url:
        return status, f"{detail}; owner confirmed in the panel that the peer has no public route"
    return combine([status, NOT_EVALUATED]), f"{detail}; public exposure of the peer not checked"


def check_restart(base: str, key: str, wait_seconds: int = 90) -> tuple[str, str]:
    before = get_json(f"{base}/health")["boot"]
    try:
        get_json(f"{base}/crash", key, 10)
    except (OSError, ValueError):
        pass  # the connection may drop as the process exits
    deadline = time.monotonic() + wait_seconds
    while time.monotonic() < deadline:
        try:
            if get_json(f"{base}/health", timeout=5)["boot"] != before:
                return PASS, "pod restarted by itself after a crash"
        except (OSError, ValueError, KeyError):
            pass
        time.sleep(3)
    return FAIL, f"pod did not come back within {wait_seconds}s"


def run_gate(call) -> tuple[str, str]:
    try:
        return call()
    except (OSError, ValueError, KeyError) as error:
        return NOT_EVALUATED, f"could not measure: {error}"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True, help="public URL of probe A")
    parser.add_argument("--plain", default="hello-micropod", help="expected PROBE_PLAIN")
    parser.add_argument("--port", type=int, default=7208)
    parser.add_argument("--vcpu", type=int, required=True)
    parser.add_argument("--ram-mb", type=int, required=True)
    parser.add_argument("--slow-seconds", type=int, default=SLOW_SECONDS)
    parser.add_argument("--peer-public-url", help="a public URL of probe B that must NOT answer")
    parser.add_argument("--peer-has-no-public-url", action="store_true")
    parser.add_argument("--test-restart", action="store_true", help="crashes probe A on purpose")
    args = parser.parse_args(argv)
    base = args.url.rstrip("/")
    key = os.environ.get("PROBE_KEY", "")
    if not key:
        print("PROBE_KEY is not set", file=sys.stderr)
        return 2
    wanted_mb = int(args.ram_mb * ALLOC_RATIO)

    gates = [
        ("G1 image env, secret, port", lambda: judge_env(
            get_json(f"{base}/env", key), args.plain, os.environ.get("PROBE_SECRET", ""), args.port)),
        ("G2 private network", lambda: check_private(
            base, key, args.peer_public_url, args.peer_has_no_public_url)),
        ("G3 streaming and long request", lambda: check_stream(base, key, args.slow_seconds)),
        ("G4 latency", lambda: judge_latency(get_json(f"{base}/net", key, 300))),
        ("G5 resources", lambda: judge_resources(get_json(
            f"{base}/resources?workers={args.vcpu}&mb={wanted_mb}", key, 180), args.vcpu, args.ram_mb)),
        ("G6 crash restart", (lambda: check_restart(base, key)) if args.test_restart
            else (lambda: (NOT_EVALUATED, "run again with --test-restart"))),
    ]
    statuses = []
    for name, call in gates:
        status, detail = run_gate(call)
        statuses.append(status)
        print(f"{status:<14}{name}: {detail}", flush=True)
    overall = combine(statuses)
    print(f"\nAutomated result: {overall}. The manual items in the results file still apply.")
    return {PASS: 0, FAIL: 1}.get(overall, 2)


if __name__ == "__main__":
    sys.exit(main())
```

Create `deploy/micropod/test_gate_check.py`:

```python
"""A wrong verdict here is silent and would send real secrets to a platform that failed a gate."""
import hashlib

from gate_check import (FAIL, NOT_EVALUATED, PASS, combine, judge_env, judge_latency, judge_peer,
                        judge_resources, judge_sse)

SECRET_HASH = hashlib.sha256(b"dummy").hexdigest()
GOOD_ENV = {"plain": "hello", "secret_sha256": SECRET_HASH, "port": 7208}
GOOD_RESOURCES = {"machine": "x86_64", "cgroup_memory_max": str(2048 * 1_048_576),
                  "allocated_mb": 1430, "workers": 2, "speedup": 1.8}


def test_combine_nothing_measured_is_not_a_pass():
    assert combine([]) == NOT_EVALUATED
    assert combine([PASS, NOT_EVALUATED]) == NOT_EVALUATED
    assert combine([PASS, NOT_EVALUATED, FAIL]) == FAIL


def test_judge_env_matching_values_passes():
    assert judge_env(GOOD_ENV, "hello", "dummy", 7208)[0] == PASS


def test_judge_env_changed_secret_fails():
    assert judge_env(GOOD_ENV, "hello", "other", 7208)[0] == FAIL


def test_judge_env_no_local_secret_is_not_evaluated():
    assert judge_env(GOOD_ENV, "hello", "", 7208)[0] == NOT_EVALUATED


def test_judge_peer_unconfigured_is_not_evaluated():
    assert judge_peer({"configured": False})[0] == NOT_EVALUATED


def test_judge_peer_any_failure_fails():
    assert judge_peer({"configured": True, "failures": 1, "last_status": 200})[0] == FAIL


def test_judge_sse_one_event_per_second_passes():
    assert judge_sse([0.2 + i for i in range(10)], 10)[0] == PASS


def test_judge_sse_buffered_until_the_end_fails():
    assert judge_sse([9.1 + i * 0.001 for i in range(10)], 10)[0] == FAIL


def test_judge_sse_cut_stream_fails():
    assert judge_sse([0.2, 1.2], 10)[0] == FAIL


def test_judge_latency_missing_target_is_not_evaluated():
    payload = {"pooler": {"failures": 0, "p95_ms": 25.0}}
    assert judge_latency(payload)[0] == NOT_EVALUATED


def test_judge_latency_slow_database_fails():
    fine = {"failures": 0, "p95_ms": 100.0}
    payload = {"pooler": {"failures": 0, "p95_ms": 180.0}, "supabase": fine, "gemini": fine}
    assert judge_latency(payload)[0] == FAIL


def test_judge_resources_matching_plan_passes():
    assert judge_resources(GOOD_RESOURCES, 2, 2048)[0] == PASS


def test_judge_resources_one_core_sold_as_two_fails():
    assert judge_resources({**GOOD_RESOURCES, "speedup": 1.0}, 2, 2048)[0] == FAIL


def test_judge_resources_unfinished_benchmark_is_not_evaluated():
    assert judge_resources({**GOOD_RESOURCES, "speedup": None}, 2, 2048)[0] == NOT_EVALUATED


def test_judge_resources_hidden_memory_limit_is_not_evaluated():
    assert judge_resources({**GOOD_RESOURCES, "cgroup_memory_max": "max"}, 2, 2048)[0] == NOT_EVALUATED
```

> **Why:** A wrong verdict here is silent, and its cost is real secrets on a platform that failed. So the judging functions are pure and tested, and anything unmeasured is `NOT_EVALUATED` (the FIN-04 idea: green means checked).
> **Check:** `services/ai-service/.venv/Scripts/python.exe -m pytest -q deploy/micropod/test_gate_check.py` reports 15 passed. This passed on 2026-11-28 with this exact code.

---

### [ ] STEP 3 — Create the results file

Create `docs/deployment/micropod-trial-results.md`:

````markdown
# MicroPod trial results (PF-159)

> Fill this during Phase 2. Never paste a key, token, password or connection string here.

| Fact | Value |
|------|-------|
| Trial dates | |
| Datacenter | |
| Probe A plan and probe B plan | |
| Minimum top-up and amount spent | |

## Automated runs

### Run 1 (with --test-restart), date and time:

```text
```

### Run 2, date and time:

```text
```

### Run 3, date and time:

```text
```

## Manual items

Result is PASS or FAIL. A blank result counts as not passed.

| ID | Gate | Item | Required | Result | Evidence |
|----|------|------|----------|--------|----------|
| M1 | G1 | The image was pulled from a **private** registry with a pull token | Yes | | |
| M2 | G2 | The panel shows probe B with no public route | Yes | | |
| M3 | G4, G5 | Three runs at different times of day all show PASS for G4 and G5 | Yes | | |
| M4 | G5 | Written answer: does image size count against the storage volume? Both app images fit the planned size | Yes | | |
| M5 | G6 | Pod logs are visible in the panel, including the `probe-started` line | Yes | | |
| M6 | G6 | Terms of service and privacy policy are readable and name a legal entity | Yes | | |
| M7 | G6 | Support answered the written questions (record the reply time) | Yes | | |
| M8 | G6 | Written answer: what happens to pods and volumes when the balance runs out | Yes | | |
| M9 | G6 | Written answer: quota, speed and charges for traffic outside IIX | Yes | | |
| M10 | G6 | Deploy from CI: is there an API, CLI or webhook? | Record only | | |

## Changed limits

None. (If a limit changes: old value, new value, reason.)

## Decision

GO only if G1 to G5 show PASS in all three runs, G6 shows PASS in run 1, and M1 to M9 are PASS.
Runs 2 and 3 skip the crash test, so their G6 line reads NOT_EVALUATED. That is expected.

- Decision (GO or NO-GO):
- Date:
- Reason:
- Next step:
````

> **Why:** The decision has to be checkable later, including in an interview ("how did you pick the host?"). The rule is written before the results so it cannot bend to fit them.
> **Check:** The file renders, and every manual item has an empty result cell.

---

### [ ] STEP 4 — Prove the toolkit with local containers

Docker Desktop must be running. Stop the local API first, because it also uses port 7208. All outbound targets point at probe B, so the result does not depend on your internet.

```bash
export PROBE_KEY=$(openssl rand -hex 16) PROBE_SECRET=$(openssl rand -hex 16)
docker build -t pf-probe deploy/micropod/probe
docker network create pf159
docker run -d --name probe-b --network pf159 -e PROBE_KEY pf-probe
docker run -d --name probe-a --network pf159 --restart=always --cpus=2 --memory=2g -p 127.0.0.1:7208:7208 \
  -e PROBE_KEY -e PROBE_SECRET -e PROBE_PLAIN=hello-micropod \
  -e PROBE_PEER_URL=http://probe-b:7208 \
  -e PROBE_TCP_TARGETS=pooler=probe-b:7208 \
  -e PROBE_HTTPS_TARGETS=supabase=http://probe-b:7208/health,gemini=http://probe-b:7208/health \
  pf-probe

# Positive control (takes about 3 minutes because of the 120-second request)
python deploy/micropod/gate_check.py --url http://127.0.0.1:7208 --vcpu 2 --ram-mb 2048 \
  --peer-has-no-public-url --test-restart

# Negative control: one CPU sold as two must fail G5
docker update --cpus=1 probe-a
python deploy/micropod/gate_check.py --url http://127.0.0.1:7208 --vcpu 2 --ram-mb 2048 --peer-has-no-public-url

docker rm -f probe-a probe-b && docker network rm pf159
```

When both controls behave as expected, open the PR for Phase 1.

> **Why:** A checker that has never passed and never failed proves nothing. At planning time Docker was not running, so the image build, the Linux memory-limit reading and the restart check are **not yet verified**. The rest was run locally on Windows with plain Python.
> **Check:** The first run prints six `PASS` lines and exits 0. The second prints `FAIL` for G5 and exits 1.

---

## Phase 2 — Run the gate on MicroPod (owner and agent, about 2 hours over 2 days)

The owner does every account, payment, token and panel action. An agent runs local commands and the checker, and records results.

### [ ] STEP 5 — Owner: check the terms, ask support, then register

1. Before paying, find the terms of service, privacy policy and legal entity. If they appear only after sign-up, read them before the first top-up.
2. Send support these questions in writing:
   - Can a pod pull from a private registry (GHCR)? How is the pull credential stored?
   - How are secret env vars stored, and who can read them?
   - Can two pods talk on a private network, with one of them not exposed to the internet?
   - Does "Bandwidth IIX" limit or charge for traffic to Singapore and to Google APIs?
   - Does image size count against the storage volume?
   - What happens to pods and volumes when the balance runs out?
   - Is there an API, CLI or webhook to update a pod's image?
3. Register, using a password from your password manager that is used nowhere else, and add the smallest top-up.

> **Why:** If no terms exist, G6 cannot pass and the money and time are better spent on Cloud Run. Probe B (Starter) plus probe A (Standard) cost about Rp42 an hour at the listed prices, so a 48-hour trial is about Rp2.000. The minimum top-up is unknown.
> **Check:** The questions are sent, and M6 to M9 have evidence or a note that no answer exists.

---

### [ ] STEP 6 — Owner: create the dedicated Supabase demo project

Follow [runbook](../../docs/deployment/deployment-runbook.md) Langkah 3a only: a new Free project in Singapore, named for this demo. From **Connect > Session pooler**, note the pooler host name. Do not give the probe any key or password.

> **Why:** G4 must measure the real region. The probe needs only the host name and project URL, which are not secrets, so the project can still serve Cloud Run if the gate fails. A dedicated project also keeps any later leak away from real data.
> **Check:** You have the project URL `https://<ref>.supabase.co` and the pooler host.

---

### [ ] STEP 7 — Push the probe image to a private registry

```bash
# Owner: allow your CLI token to push packages, then log Docker in
gh auth refresh -h github.com -s write:packages
gh auth token | docker login ghcr.io -u rikky-hermanto --password-stdin

docker build --platform linux/amd64 -t ghcr.io/rikky-hermanto/pf-probe:1 deploy/micropod/probe
docker push ghcr.io/rikky-hermanto/pf-probe:1
```

Then the owner creates a second token for MicroPod only: a classic personal access token with the single scope `read:packages` and a 7-day expiry. Before creating it, look at the account's package list.

> **Why:** A classic token with `read:packages` can read **every** package the account can read, not only this one ⚠ (confirm in GitHub's documentation whether a narrower token now works with GHCR). Short expiry and revocation limit the damage. Never give MicroPod the CLI token.
> **Check:** The package page shows **Private**. After `docker logout ghcr.io`, `docker pull ghcr.io/rikky-hermanto/pf-probe:1` is denied.

---

### [ ] STEP 8 — Owner: deploy the two probe pods

Use the Jakarta datacenter for both. Create new random values for `PROBE_KEY` and `PROBE_SECRET` with `openssl rand -hex 16` and keep them in your password manager.

| Setting | probe-a | probe-b |
|---------|---------|---------|
| Image | `ghcr.io/rikky-hermanto/pf-probe:1` | same |
| Plan | Standard (2 vCPU, 2 GB) | Starter |
| Port | 7208 | 7208 |
| Public route | On | **Off** |
| `PROBE_KEY` (secret) | set | same value |
| `PROBE_SECRET` (secret) | set | not set |
| `PROBE_PLAIN` | `hello-micropod` | not set |
| `PROBE_PEER_URL` | probe-b's **internal** address with port 7208 | not set |
| `PROBE_TCP_TARGETS` | `pooler=<pooler-host>:5432` | not set |
| `PROBE_HTTPS_TARGETS` | `supabase=https://<ref>.supabase.co/rest/v1/,gemini=https://generativelanguage.googleapis.com/v1beta/models` | not set |

If the private image cannot be pulled, or probe-b cannot be kept private, record the gate as failed and go to STEP 10.

> **Why:** These two pods mirror the real shape: a public API and a private AI service. The HTTPS targets answer 401 or 403 without a key, which still measures the round trip. A gateway in front of Supabase may answer from nearby, so the pooler TCP time is the better measure of distance to the database.
> **Check:** `https://<probe-a>/health` answers over HTTPS, and M1, M2 and M5 have evidence.

---

### [ ] STEP 9 — Run the gate three times

```bash
read -rsp "PROBE_KEY: " PROBE_KEY; echo; export PROBE_KEY
read -rsp "PROBE_SECRET: " PROBE_SECRET; echo; export PROBE_SECRET

# Run 1
python deploy/micropod/gate_check.py --url https://<probe-a> --vcpu 2 --ram-mb 2048 \
  --peer-has-no-public-url --test-restart
```

Run it twice more without `--test-restart`: once in the evening (19:00 to 22:00 WIB) and once on another day. Use `--peer-has-no-public-url` only after you have seen in the panel that probe-b has no public route. If the panel always gives it a public address, pass `--peer-public-url <that address>` instead. Paste each output into the results file.

> **Why:** Shared CPU and busy network links change by the hour, so one good run proves little. One benchmark also cannot prove a vCPU is "dedicated". It can only show whether two workers really run in parallel. The checker prints no secret values.
> **Check:** Three outputs are in the results file.

---

### [ ] STEP 10 — Decide: GO or NO-GO

Apply the rule in the results file. Anything that is not `PASS`, including `NOT_EVALUATED` and a blank manual item, means NO-GO.

On **NO-GO**: delete both pods, revoke the `read:packages` token, write the decision and reason, add a MicroPod entry to the comparison doc, and continue with Cloud Run. PF-156 Phase 2 needs PR #130, which is merged, so run:

```
/execute plans/in-progress/PF-156-deploy-bundle-a-auto-deploy-todo.md phase 2
```

Then close this ticket and leave Phase 3 unchecked, marked as not applicable. On **GO**: delete the probe pods, keep the results file, and start Phase 3.

> **Why:** Two cases are judgment calls that only the owner can make (see "Stop and ask if"). Everything else follows the rule, so sunk cost does not decide.
> **Check:** The Decision section is filled in, and the MicroPod panel shows no probe pods.

---

## Phase 3 — Deploy the demo (only on GO, about one day)

### [x] STEP 11 — Merge PR #130

> **Done 2026-12-26**, outside this plan, with all CI gates run on the merged code.

Update the branch first so CI runs against current `main`, then the owner reviews and merges.

```bash
gh pr update-branch 130
gh pr checks 130 --watch
```

> **Why:** Without it, `/mcp` on the AI service has no authentication, `/health` stays red outside a laptop, and the reranker downloads its model on every start. On 2026-11-28 the branch was 14 commits behind `main`. A trial merge was clean, and the merged AI Dockerfile keeps both the hashed lockfile (PF-157) and the baked model, but CI has not run on that combination.
> **Check:** After the merge, `main` contains `/health/live` in `Program.cs` and `mcp_enabled` in `app/config.py`.

---

### [ ] STEP 12 — Env templates, their test, and the ignore rule

Create `deploy/micropod/api.env.example`:

```dotenv
# PF-159: API pod on MicroPod. Copy to api.env (gitignored), fill it in, paste into the panel.
# Blank values are secrets or per-deployment URLs. Never commit a filled copy.
ASPNETCORE_ENVIRONMENT=Production
OTEL_ENABLED=false
Supabase__Url=
Supabase__AnonKey=
Supabase__ServiceRoleKey=
Supabase__JwtValidationMode=Jwks
Supabase__JwtIssuer=
Supabase__JwtAudience=authenticated
ConnectionStrings__Default=
AiService__BaseUrl=
AiService__InternalApiKey=
AiChat__OwnerSigningSecret=
CashflowPilot__Enabled=true
CashflowPilot__CheckedMutationsEnabled=true
AiChat__Enabled=true
AiChat__AgentsEnabled=false
# PF-157 defaults to 500 AI calls per user per day. A demo needs far fewer.
AiRateLimit__PerDay=100
Cors__AllowedOrigins__0=
```

Create `deploy/micropod/ai.env.example`:

```dotenv
# PF-159: AI service pod on MicroPod. Copy to ai.env (gitignored), fill it in, paste into the panel.
# Blank values are secrets or per-deployment URLs. Never commit a filled copy.
AI_PROVIDER=gemini
AI_MODEL=gemini-2.5-flash
EMBEDDING_PROVIDER=gemini
LOG_LEVEL=INFO
CASHFLOW_PILOT_ENABLED=true
AI_CHAT_ENABLED=true
AI_AGENTS_ENABLED=false
MCP_ENABLED=false
OTEL_ENABLED=false
NET_API_BASE_URL=
GEMINI_API_KEY=
INTERNAL_API_KEY=
OWNER_SIGNING_SECRET=
DATABASE_URL=
```

Create `deploy/micropod/test_env_templates.py`:

```python
"""The committed templates must never carry a secret, and must keep the public demo's safe flags."""
from pathlib import Path

import pytest

HERE = Path(__file__).parent
BLANK = {
    "api.env.example": {"Supabase__ServiceRoleKey", "ConnectionStrings__Default",
                        "AiService__InternalApiKey", "AiChat__OwnerSigningSecret"},
    "ai.env.example": {"GEMINI_API_KEY", "INTERNAL_API_KEY", "OWNER_SIGNING_SECRET", "DATABASE_URL"},
}
FIXED = {
    "api.env.example": {"ASPNETCORE_ENVIRONMENT": "Production", "OTEL_ENABLED": "false",
                        "AiChat__AgentsEnabled": "false", "CashflowPilot__Enabled": "true"},
    "ai.env.example": {"MCP_ENABLED": "false", "OTEL_ENABLED": "false", "AI_AGENTS_ENABLED": "false",
                       "CASHFLOW_PILOT_ENABLED": "true"},
}


def read(name: str) -> dict[str, str]:
    lines = (HERE / name).read_text(encoding="utf-8").splitlines()
    return dict(line.split("=", 1) for line in lines if line and not line.startswith("#"))


@pytest.mark.parametrize("name", BLANK)
def test_template_secret_keys_are_present_and_blank(name):
    values = read(name)
    assert {key: values.get(key) for key in BLANK[name]} == {key: "" for key in BLANK[name]}


@pytest.mark.parametrize("name", FIXED)
def test_template_public_demo_flags_stay_safe(name):
    values = read(name)
    assert {key: values.get(key) for key in FIXED[name]} == FIXED[name]
```

Append to `.gitignore`:

```gitignore

# PF-159: filled env files for hosted pods. The committed templates end in .env.example.
deploy/**/*.env
```

> **Why:** On 2026-11-28 `git check-ignore` showed that a filled `deploy/micropod/api.env` would **not** be ignored: the existing `.env` and `.env.*` rules do not match that name (SEC-01, SEC-04). Do this before any file is filled in.
> **Check:** `git check-ignore -v deploy/micropod/api.env` prints the new rule. `git check-ignore deploy/micropod/api.env.example` prints nothing. `services/ai-service/.venv/Scripts/python.exe -m pytest -q deploy/micropod` reports 19 passed.

---

### [ ] STEP 13 — Build, check and push both images

Create `deploy/micropod/push-images.sh`:

```bash
#!/usr/bin/env bash
# PF-159: build both app images from the current commit, check them, push them to GHCR.
set -euo pipefail
cd "$(dirname "$0")/../.."
REG="${REG:-ghcr.io/rikky-hermanto}"

if [ -n "$(git status --porcelain -- apps/api services/ai-service)" ]; then
  echo "Commit or stash changes in apps/api and services/ai-service first." >&2
  exit 1
fi
TAG="$(git rev-parse HEAD)"

docker build --platform linux/amd64 -t "$REG/pf-api:$TAG" apps/api
docker build --platform linux/amd64 -t "$REG/pf-ai:$TAG" services/ai-service

# Each check must succeed, so a Docker error also stops the push.
docker run --rm --entrypoint sh "$REG/pf-api:$TAG" -c 'test ! -e /app/appsettings.Development.json'
docker run --rm --entrypoint sh "$REG/pf-ai:$TAG" -c 'test ! -e /app/.env'

docker push "$REG/pf-api:$TAG"
docker push "$REG/pf-ai:$TAG"
docker images --format '{{.Repository}}:{{.Tag}}  {{.Size}}' | grep -F "$TAG"
echo "Deploy tag: $TAG"
```

```bash
bash deploy/micropod/push-images.sh
```

> **Why:** A full commit SHA as the tag makes "what is running" and rollback unambiguous, and matches PF-156. The two checks fail closed.
> **Check:** The script ends with the two image sizes and the tag, and both new packages show **Private**.

---

### [ ] STEP 14 — Measure the AI service and choose plans

Follow runbook Langkah 2: run the AI container locally, then record `docker stats` memory at idle, during one chat question and during one PDF upload. Idle was 404 MiB in PF-156.

| Rule | Detail |
|------|--------|
| AI plan | The smallest plan where peak memory is at most 70% of its RAM: up to 1.4 GB fits Standard, up to 2.8 GB fits Pro |
| API plan | Start with Starter (1 GB) ⚠ not measured. Move up if the panel shows memory above 70% |
| Storage | Compare each image size with the plan's storage, using the M4 answer |

With Starter and Standard the list price is Rp30.000 a month running all the time. With Pro for the AI service it is Rp50.000.

> **Why:** Picking by guess leads to out-of-memory restarts during the demo.
> **Check:** The peak, both image sizes and the chosen plans are in the results file.

---

### [ ] STEP 15 — Load the schema and lock down Auth

Follow runbook Langkah 3b to 3d on the project from STEP 6. Before the first push, list what will run and have the owner confirm the target project:

```bash
supabase link --project-ref <ref>
supabase db push --dry-run
supabase db push
```

> **Why:** `supabase link` points this repo at a cloud project, so confirm the ref. Auth settings do not travel with `db push`: signup and anonymous sign-in must be turned off by hand, or strangers can spend the LLM quota.
> **Check:** The tables, the `bank-statements` bucket and the `vector` extension exist, and a signup request with the anon key is rejected.

---

### [ ] STEP 16 — Owner: deploy the AI pod, then the API pod

1. Create **new** values: two with `openssl rand -base64 32` (internal API key and owner signing secret), and a Gemini key from an AI Studio project **without billing**. Reuse nothing from your local `.env`.
2. Copy each template to `api.env` and `ai.env` and fill them in. The two internal keys and the two signing secrets must match across the files.
3. Paste the values into the panel yourself, using its secret type for every key that was blank and secret.
4. Create `pf-ai` first: port 8000, plan from STEP 14, **public route off**.
5. Create `pf-api`: port 7208, public route on. Set `AiService__BaseUrl` to the AI pod's internal address, for example `http://<ai-internal-name>:8000`. Set `NET_API_BASE_URL` on the AI pod to the API's internal address.
6. Create a new 90-day `read:packages` pull token for the app images, then delete the local `api.env` and `ai.env` after saving the values in your password manager.

Value formats (JWT mode, Npgsql string, asyncpg URL with `?sslmode=require`) are in runbook Langkah 3d.

> **Why:** The API needs the AI address. The AI service opens the database during startup, so a wrong `DATABASE_URL` shows up as a restart loop. The API also refuses to start when the internal key or signing secret is missing.
> **Check:** `curl https://<api>/health/live` returns 200. `curl https://<api>/health` shows Database and AI Service Healthy. The panel shows no public address for `pf-ai`.

---

### [ ] STEP 17 — Point Vercel, CORS and Auth at MicroPod

Follow runbook Langkah 9 and 10, with these differences: `VITE_API_URL` is the MicroPod API address, and CORS is the `Cors__AllowedOrigins__0` env var on the `pf-api` pod (restart the pod after changing it). Set the Supabase Site URL and Redirect URLs to the Vercel domain.

> **Why:** `VITE_*` values are built into the site, so switching to Cloud Run later means changing `VITE_API_URL` and redeploying. Vercel's git deploy stays on here: a merge to `main` updates the frontend but **not** the backend, so update the pods after any change to the API contract.
> **Check:** Sign-in works on the Vercel domain with no CORS error, and refreshing `/cashflow` still loads the page.

---

### [ ] STEP 18 — Synthetic data and smoke test

Create the demo account and data as in runbook Langkah 11. **Synthetic data only.** Then check:

| Check | Pass when |
|-------|-----------|
| Health | `/health/live` is 200 and `/health` is Healthy |
| AI service private | No public address answers for `pf-ai` |
| Signup closed | A signup request with the anon key is rejected |
| CSV import | `bca-sample.csv` saves and the pyramid recalculates |
| PDF upload | A synthetic PDF returns extracted rows |
| Chat | The answer appears piece by piece, not all at once |
| Deep link | Refreshing `/cashflow` works |
| Speed | Record the time to load Journey and to finish an import. The owner judges whether it is fine to show |
| Restart | After restarting both pods in the panel, all of the above still work |
| Memory | The panel shows both pods under 70% after the tests |

> **Why:** The probe tests the platform, not our app on it. The journey pass makes many database calls in sequence, so the distance from Jakarta to Singapore adds up in a way one latency sample does not show.
> **Check:** Every row passes, and the timings are in the results file.

---

### [ ] STEP 19 — Write the demo runbook and record the outcome

Create `docs/deployment/micropod-demo-runbook.md`:

````markdown
# MicroPod demo runbook (PF-159)

Synthetic data only. Prices and platform behavior come from the trial in
[micropod-trial-results.md](micropod-trial-results.md).

## Before an interview

| When | Do |
|------|----|
| 3 days before | Check the MicroPod balance covers at least 14 more days, and that the pull token has not expired |
| 1 day before | Resume the Supabase project if it is paused. Sign in, open Journey, run one import and one chat |
| 10 minutes before | Open the app and call `<api>/health` |

Use the demo account. Never use the owner account.

## Update after a merge

1. If the merge adds a migration: `supabase db push --dry-run`, then `supabase db push`. Migrations must work with the code still running.
2. `bash deploy/micropod/push-images.sh` from a clean `main`.
3. In the panel, set the new SHA tag on `pf-ai`, wait until it runs, then on `pf-api`.
4. Check `<api>/health`, sign in and open Journey.

## Rollback

Set the previous SHA tag on the pod. A migration is never rolled back by hand: write a new one.
If MicroPod itself is down, deploy the same code to Cloud Run with PF-156, then change
`VITE_API_URL` in Vercel and redeploy.

## Teardown

1. Delete `pf-api` and `pf-ai` and their volumes.
2. Revoke the GHCR pull token.
3. Delete the Gemini key.
4. Rotate the Supabase service role key and database password, or delete the demo project.
5. Remove the saved internal key and signing secret from the password manager.
6. Remove `VITE_API_URL` from Vercel or point it at the new host.

Do steps 2 to 4 immediately if you suspect the platform leaked anything.
````

Then add a MicroPod entry with the measured numbers to [deployment-comparison.md](../../docs/deployment/deployment-comparison.md), and link the results file and runbook from [docs/INDEX.md](../../docs/INDEX.md).

> **Why:** A prepaid balance and an expiring token are two ways the demo can die quietly before an interview.
> **Check:** Walk the update section once with a trivial change, and confirm both pods run the new tag.

---

## Notes

- **G2 is stricter than Bundle A on purpose.** The PF-156 runbook runs the AI service with a public address protected by the internal key (chat routes also need a signed owner token). On an unverified vendor this plan asks for a private AI service.
- **The repository is public**, and after PR #130 the images should hold no secrets. A public image would therefore reveal little, but accepting it instead of a private registry changes G1 and is an owner decision.
- **Why a separate probe:** the real AI service cannot boot without a database connection string.
- **Planning-time verification (2026-11-28):** 19 unit tests passed. A local run on Windows showed G1, G3 and G4 passing, G2 failing when the peer was public, `NOT_EVALUATED` for unmeasured checks, and 401 without the probe key. Not verified: the Docker build, the Linux memory-limit reading and the restart check (STEP 4 covers them).
- **Local Python quirk:** `services/ai-service/.venv` could not start `multiprocessing` child processes during planning (timed out after 30 seconds), while the base Python 3.11 could. Run the probe in Docker. The checker itself does not spawn processes.
- **CI does not run `deploy/micropod` tests.** Run them by hand when those files change.
- **If the panel offers an API or CLI** (M10), automatic deploy to MicroPod is a follow-up ticket, not part of this one.
- No financial calculation, threshold or rate shown to users changes in this ticket (FIN-02, FIN-05 and FIN-06 are not affected). The gate limits are engineering limits.

## Execution Notes

### Phase 1 — Build the gate toolkit

Model: **Sonnet 5.5** · Effort: **medium**. The code is given in full, holds no real secret, and STEP 4 proves it both ways.
Before you start: Docker Desktop is running and the local API is stopped.

```
/execute plans/in-progress/PF-159-micropod-hosting-gate-trial-todo.md phase 1
```

### Phase 2 — Run the gate on MicroPod

Model: **Opus 5.5** · Effort: **high**. It handles a registry token and decides whether real secrets may go to this vendor.
Before you start: the Phase 1 PR is merged, and the owner has done STEP 5.

```
/execute plans/in-progress/PF-159-micropod-hosting-gate-trial-todo.md phase 2
```

### Phase 3 — Deploy the demo

Model: **Opus 5.5** · Effort: **high**. First public exposure, secrets and Auth settings.
Before you start: the results file says GO.

```
/execute plans/in-progress/PF-159-micropod-hosting-gate-trial-todo.md phase 3
```

### Stop and ask if

- Only G2 fails, or G1 fails only because private registries are not supported. The owner decides whether to relax that gate. The default is NO-GO.
- The terms let the provider read or reuse customer data, or no terms exist.
- Any step would put a real bank statement, or a credential used anywhere else, on MicroPod.
- AI service peak memory is above 2.8 GB, or `supabase db push` wants to drop or rewrite data.
