#!/usr/bin/env node
/**
 * Live end-to-end tests and SQL access tests on a disposable stack. Never touches the normal local stack.
 *
 *   node scripts/e2e-live.mjs run  [-- <playwright args>]   build, start, test, always clean up
 *   node scripts/e2e-live.mjs up                            start and keep running (Ctrl+C or `stop` ends it)
 *   node scripts/e2e-live.mjs test [--phase sql|journeys|expiry|all] [-- <playwright args>]
 *                                                           run checks against a stack started with `up`
 *   node scripts/e2e-live.mjs stop [--leftovers]            stop the stack; --leftovers also clears one
 *                                                           that has no state file (a crashed run)
 *
 * Supabase keys are read from the CLI when needed and passed on through the environment only. The state
 * file holds ports, process ids and paths. Child output is redacted before it is printed.
 */
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FRONTEND = path.join(REPO, 'apps', 'frontend');
const API_PROJECT = path.join(REPO, 'apps', 'api', 'src', 'PersonalFinance.Api');
const STATE_FILE = path.join(os.tmpdir(), 'pf-e2e-live.json');

// Its own project id, so cleanup can never delete the volumes of a hand-made PF-S08 harness: those can
// hold a restored copy of real data (see the 2026-10-14 rehearsal in the PF-S08 runbook).
const PROJECT_ID = 'personal-finance-e2e-live';
const PF_S08_PROJECT_ID = 'personal-finance-pf-s08-harness'; // same ports, so never both at once
const DB_CONTAINER = `supabase_db_${PROJECT_ID}`;
const SUPABASE_URL = 'http://127.0.0.1:55421';
const FRONTEND_PORT = 8088; // playwright.live.config.ts; also the only origin the API's CORS allows
const HARNESS_PORTS = [55420, 55421, 55422, 55423, 55424, 55425, 55426, 55427, 55429, 18083];
const ENFORCE_MIGRATION = '20261009090000_pf_s08_owner_enforce.sql';

// Who can read and write which rows, checked in the database itself. The .NET fake (FakePostgrest) cannot see
// this. Each file only reads or rolls back its own fixtures. runSqlFile can reach DB_CONTAINER and nothing else.
const ACCESS_TESTS = [
  'pf-s08-rls-smoke.sql',
  'pf-s08-deferred-modules-rls.sql',
  'pf-154-goals-rls.sql',
  'pf-s08-exposed-grants.sql',
];

const DEFAULT_JWT_EXPIRY = 3600;
// Short enough to wait for, long enough to sign in and read a page before it runs out.
const SHORT_JWT_EXPIRY = 20;

// ── Small helpers ───────────────────────────────────────────────────────────

const secrets = new Set();
const redact = (text) => {
  let out = String(text);
  for (const secret of secrets) out = out.replaceAll(secret, '[redacted]');
  return out
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted]')
    .replace(/sb_(secret|publishable)_[\w-]+/g, '[redacted]');
};
const log = (message) => console.log(`[e2e-live] ${redact(message)}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Refused extends Error {}

/** The caller's environment without provider keys or settings that could point at another stack. */
function cleanEnv(extra = {}) {
  const blocked = /(API_KEY|ANTHROPIC|OPENAI|GEMINI|GOOGLE|LANGFUSE|LANGSMITH|SUPABASE|VITE_|^PG|ConnectionStrings|OWNER_SIGNING|^AiService|^AiChat|^ASPNETCORE|^DOTNET_ENVIRONMENT)/i;
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !blocked.test(name)));
  return { ...env, ...extra };
}

/** Runs a program without a shell. Output is captured, and shown redacted only when it fails. */
function run(command, args, { env = cleanEnv(), cwd = REPO, input, allowFailure = false, timeoutMs = 600_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.stdin.on('error', () => {}); // the program may exit before reading everything
    child.stdin.end(input ?? '');
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 || allowFailure) return resolve({ code, stdout, stderr });
      const tail = redact(`${stdout}\n${stderr}`).trim().split('\n').slice(-40).join('\n');
      reject(new Error(`${path.basename(command)} ${args.slice(0, 3).join(' ')} failed (exit ${code}):\n${tail}`));
    });
  });
}

function supabaseCli() {
  const names = process.platform === 'win32' ? ['supabase.exe', 'supabase'] : ['supabase'];
  const found = names.map((name) => path.join(REPO, 'node_modules', 'supabase', 'bin', name)).find((p) => fs.existsSync(p));
  if (!found) throw new Refused('The Supabase CLI is not installed. Run `npm ci` in the repository root.');
  return found;
}
const supabase = (args, options) => run(supabaseCli(), args, options);

const canListen = (port, host) => new Promise((resolve) => {
  const server = net.createServer();
  server.once('error', () => resolve(false));
  server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
});

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

const isAlive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
};

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return null; }
}

/** Containers and volumes of one Supabase CLI project, matched on its exact project id. */
async function harnessResources(projectId = PROJECT_ID) {
  const label = `label=com.supabase.cli.project=${projectId}`;
  const list = async (args) => (await run('docker', args)).stdout.split('\n').map((line) => line.trim()).filter(Boolean);
  const containers = await list(['ps', '-a', '--filter', label, '--format', '{{.Names}}']);
  const volumes = await list(['volume', 'ls', '--filter', label, '--format', '{{.Name}}']);
  return { containers, volumes };
}

// ── Stack ───────────────────────────────────────────────────────────────────

async function preflight() {
  const state = readState();
  if (state && isAlive(state.supervisorPid)) {
    throw new Refused(`A live stack is already running (process ${state.supervisorPid}). Use \`test\`, or \`stop\` first.`);
  }
  const { containers, volumes } = await harnessResources();
  if (containers.length || volumes.length) {
    throw new Refused(
      `Another ${PROJECT_ID} stack exists (${[...containers, ...volumes].join(', ')}). ` +
      'It was left alone. If nobody is using it, run `node scripts/e2e-live.mjs stop --leftovers`.');
  }
  const pfS08 = await harnessResources(PF_S08_PROJECT_ID);
  if (pfS08.containers.length) {
    throw new Refused(`A ${PF_S08_PROJECT_ID} stack exists and uses the same ports (${pfS08.containers.join(', ')}). It was left alone.`);
  }
  const busy = [];
  for (const port of [...HARNESS_PORTS, FRONTEND_PORT]) {
    if (!(await canListen(port, '0.0.0.0')) || !(await canListen(port, '127.0.0.1'))) busy.push(port);
  }
  if (busy.length) throw new Refused(`These ports are in use: ${busy.join(', ')}. Nothing was started.`);
}

/** The PF-S08 staged copy: historical migrations up to owner-expand; the rest follow after the ownership gate. */
async function createWorkdir() {
  const workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-e2e-live-'));
  const migrations = path.join(workdir, 'supabase', 'migrations');
  fs.mkdirSync(migrations, { recursive: true });
  const replace = (text, from, to) => {
    if (!text.includes(from)) throw new Error(`supabase/config.toml no longer contains ${from}`);
    return text.replaceAll(from, to);
  };
  let config = fs.readFileSync(path.join(REPO, 'supabase', 'config.toml'), 'utf8');
  config = replace(config, 'project_id = "personal-finance"', `project_id = "${PROJECT_ID}"`);
  for (const port of [54320, 54321, 54322, 54323, 54324, 54327, 54329]) {
    config = replace(config, String(port), String(port + 1100));
  }
  config = replace(config, 'inspector_port = 8083', 'inspector_port = 18083');
  // Every run signs in several times from one address, and `up` mode repeats that within minutes.
  config = replace(config, 'sign_in_sign_ups = 30', 'sign_in_sign_ups = 1000');
  fs.writeFileSync(path.join(workdir, 'supabase', 'config.toml'), config);
  await copyMigrations(workdir, (name) => name < ENFORCE_MIGRATION);
  return workdir;
}

/**
 * Asks Git for the list, so new uncommitted migrations count but ignored ones do not. An ignored file here is
 * a personal seed: it must not reach the test database, and it makes the empty-harness guard refuse to go on.
 */
async function copyMigrations(workdir, include) {
  const source = path.join(REPO, 'supabase', 'migrations');
  const { stdout } = await run('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', source]);
  const names = stdout.split('\n').map((line) => path.basename(line.trim()))
    .filter((name) => name.endsWith('.sql') && fs.existsSync(path.join(source, name)) && include(name)).sort();
  if (!names.length) throw new Error('No migrations matched the stage');
  for (const name of names) fs.copyFileSync(path.join(source, name), path.join(workdir, 'supabase', 'migrations', name));
}

const UNUSED_SERVICES = ['studio', 'imgproxy', 'edge-runtime', 'logflare', 'vector', 'mailpit', 'postgres-meta', 'supavisor'];

/**
 * Starts only what the app needs. The CLI gives slow services 30 seconds and then tears everything
 * down, which a busy machine or CI runner can miss, so readiness is checked here instead.
 */
async function startSupabase(workdir, { minimal = false } = {}) {
  const skip = minimal ? [...UNUSED_SERVICES, 'realtime', 'storage-api'] : UNUSED_SERVICES;
  await supabase(['start', '--workdir', workdir, '--ignore-health-check', '-x', skip.join(',')]);
  const waiting = new Set(['auth', 'rest', ...(minimal ? [] : ['realtime', 'storage'])]
    .map((service) => `supabase_${service}_${PROJECT_ID}`));
  const deadline = Date.now() + 180_000;
  while (waiting.size) {
    const { stdout } = await run('docker', ['ps', '--filter', `label=com.supabase.cli.project=${PROJECT_ID}`,
      '--format', '{{.Names}}\t{{.Status}}']);
    for (const line of stdout.split('\n')) {
      const [name, status = ''] = line.trim().split('\t');
      // PostgREST has no health check in its image; running is all Docker can say about it.
      if (status.includes('(healthy)') || (status.startsWith('Up') && !status.includes('('))) waiting.delete(name);
    }
    if (!waiting.size) break;
    if (Date.now() > deadline) throw new Error(`Not healthy after 3 minutes: ${[...waiting].join(', ')}`);
    await sleep(1_000);
  }
  for (const url of [`${SUPABASE_URL}/auth/v1/health`, `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`]) {
    // Through the gateway. An answer below 500 means the route works; keys are not needed to see that.
    while (await fetch(url).then((r) => r.status >= 500, () => true)) {
      if (Date.now() > deadline) throw new Error(`No answer from ${url}`);
      await sleep(500);
    }
  }
}

const runSqlFile = (file) => run('docker', [
  'exec', '-i', DB_CONTAINER, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres', '-f', '-',
], { input: fs.readFileSync(path.join(REPO, 'supabase', file), 'utf8') });

/** Same order as docs/operations/runbooks/pf-s08-cashflow-pilot.md: expand, map, preflight, gate, enforce, later. */
async function buildDatabase(workdir) {
  log('Starting the disposable Supabase stack (expand stage)…');
  await startSupabase(workdir);
  log('Mapping fixture owners, preflight and ownership gate…');
  await runSqlFile('scripts/pf-s08-map-disposable-fixture.sql');
  await runSqlFile('scripts/pf-s08-ownership-preflight.sql');
  await runSqlFile('scripts/pf-s08-ownership-gate.sql');
  log('Applying the enforce stage and every later migration…');
  await copyMigrations(workdir, (name) => name >= ENFORCE_MIGRATION);
  await supabase(['migration', 'up', '--local', '--workdir', workdir]);
}

async function readKeys(workdir) {
  const { stdout } = await supabase(['status', '--workdir', workdir, '-o', 'env']);
  const values = Object.fromEntries(stdout.split('\n').filter((line) => line.includes('=')).map((line) => {
    const at = line.indexOf('=');
    return [line.slice(0, at).trim(), line.slice(at + 1).trim().replace(/^["']|["']$/g, '')];
  }));
  for (const name of ['ANON_KEY', 'SERVICE_ROLE_KEY', 'JWT_SECRET', 'SECRET_KEY', 'PUBLISHABLE_KEY']) {
    if (values[name]) secrets.add(values[name]);
  }
  if (values.API_URL?.replace(/\/$/, '') !== SUPABASE_URL) throw new Error('Supabase status points outside the disposable stack');
  if (!values.ANON_KEY || !values.SERVICE_ROLE_KEY) throw new Error('Supabase status returned no keys');
  return { anonKey: values.ANON_KEY, serviceRoleKey: values.SERVICE_ROLE_KEY };
}

/** Restarts the stack with another access-token lifetime. Data survives; there is no live reload for this. */
async function setJwtExpiry(workdir, seconds) {
  const file = path.join(workdir, 'supabase', 'config.toml');
  const config = fs.readFileSync(file, 'utf8');
  const current = Number(/^jwt_expiry\s*=\s*(\d+)/m.exec(config)?.[1]);
  if (!current) throw new Error('jwt_expiry not found in the disposable config');
  if (current === seconds) return;
  log(`Restarting Supabase with ${seconds}-second access tokens…`);
  await supabase(['stop', '--workdir', workdir]);
  fs.writeFileSync(file, config.replace(/^jwt_expiry\s*=.*$/m, `jwt_expiry = ${seconds}`));
  // The expiry journey uses neither Realtime nor Storage, and they are the slowest to come back.
  await startSupabase(workdir, { minimal: seconds !== DEFAULT_JWT_EXPIRY });
}

/**
 * Stands in for the Python AI service, so no provider is ever called. It answers the health probe and
 * declines to categorize; any other route is a 501, which the API treats as "AI unavailable".
 * It also carries the control route `stop` uses.
 */
async function startStub(token, onStop) {
  const calls = {};
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://stub');
    const reply = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    request.resume();
    if (url.pathname.startsWith('/__e2e/')) {
      if (request.headers['x-e2e-run'] !== token) return reply(403, {});
      if (url.pathname === '/__e2e/stop' && request.method === 'POST') { reply(202, {}); return onStop(); }
      return reply(404, {});
    }
    calls[url.pathname] = (calls[url.pathname] ?? 0) + 1;
    if (url.pathname === '/health') return reply(200, { status: 'healthy' });
    if (url.pathname === '/categorize') return reply(200, { category: 'Uncategorized', confidence: 0, rule_seed_allowed: false });
    return reply(501, { detail: 'Not available in the e2e stub' });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { port: server.address().port, calls, close: () => { server.close(); server.closeAllConnections(); } };
}

async function startApi(workdir, keys, stubPort) {
  log('Building the API…');
  await run('dotnet', ['build', path.join(API_PROJECT, 'PersonalFinance.Api.csproj'), '-c', 'Debug', '-v', 'q', '--nologo'], {
    env: cleanEnv({ DOTNET_CLI_TELEMETRY_OPTOUT: '1' }),
  });
  const outputs = path.join(API_PROJECT, 'bin', 'Debug');
  const dll = fs.readdirSync(outputs).map((dir) => path.join(outputs, dir, 'PersonalFinance.Api.dll'))
    .filter((file) => fs.existsSync(file))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  if (!dll) throw new Error('The API build produced no PersonalFinance.Api.dll');

  // The content root holds only the tracked settings, so a developer's git-ignored
  // appsettings.Development.json (real URL, chat flags, keys) is never read.
  const contentRoot = path.join(workdir, 'api');
  fs.mkdirSync(contentRoot);
  fs.copyFileSync(path.join(API_PROJECT, 'appsettings.json'), path.join(contentRoot, 'appsettings.json'));

  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const child = spawn('dotnet', [dll], {
    cwd: contentRoot,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: cleanEnv({
      ASPNETCORE_URLS: url,
      ASPNETCORE_ENVIRONMENT: 'Development',
      Supabase__Url: SUPABASE_URL,
      Supabase__AnonKey: keys.anonKey,
      Supabase__JwtValidationMode: 'Jwks',
      Supabase__JwtIssuer: `${SUPABASE_URL}/auth/v1`,
      Supabase__JwtAudience: 'authenticated',
      CashflowPilot__Enabled: 'true',
      CashflowPilot__CheckedMutationsEnabled: 'true',
      Cors__AllowedOrigins__0: `http://127.0.0.1:${FRONTEND_PORT}`,
      AiService__BaseUrl: `http://127.0.0.1:${stubPort}`,
      AiService__InternalApiKey: randomBytes(24).toString('hex'),
      AiChat__Enabled: 'false',
      AiChat__AgentsEnabled: 'false',
      // Only the /health page uses this. The default would knock on whatever runs on port 5432.
      ConnectionStrings__Default: 'Host=127.0.0.1;Port=55422;Database=postgres;Username=postgres;Password=postgres',
      // Discard port: test traffic must not land in the normal stack's dashboards.
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:9',
    }),
  });
  const output = [];
  const keep = (chunk) => { output.push(...redact(chunk).split('\n')); output.splice(0, output.length - 60); };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  const api = { child, port, url, output };

  for (let attempt = 0; attempt < 240; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`The API exited during startup:\n${output.join('\n')}`);
    // An unlisted /api route answers 404 once the gate is in the pipeline.
    const status = await fetch(`${url}/api/e2e-live-readiness`).then((r) => r.status, () => 0);
    if (status === 404) return api;
    await sleep(250);
  }
  await killApi(api);
  throw new Error(`The API did not become ready:\n${output.join('\n')}`);
}

/**
 * Proves the API at that URL is the process started here: its health check must reach this run's stub.
 * The Playwright setup project then proves that it reads the disposable database (see support/stack.ts).
 */
async function verifyApi(api, stub) {
  const before = stub.calls['/health'] ?? 0;
  await fetch(`${api.url}/health`).then((r) => r.arrayBuffer());
  if (api.child.exitCode !== null || (stub.calls['/health'] ?? 0) <= before) {
    throw new Error('The API at the test URL is not the one this run started');
  }
}

async function killApi(api) {
  if (!api || api.child.exitCode !== null || api.child.signalCode !== null) return;
  const closed = new Promise((resolve) => api.child.once('close', resolve));
  api.child.kill();
  await Promise.race([closed, sleep(8_000)]);
  if (api.child.exitCode === null && api.child.signalCode === null) api.child.kill('SIGKILL');
}

async function warnOnClockSkew() {
  const { stdout } = await run('docker', ['exec', DB_CONTAINER, 'date', '-u', '+%s'], { allowFailure: true });
  const skew = Number(stdout.trim()) - Date.now() / 1000;
  if (Math.abs(skew) > 3) log(`Warning: the Docker clock is ${skew.toFixed(0)}s away from this machine; token checks may fail.`);
}

/** Starts everything. On failure it removes whatever it had started. */
async function startStack(onStop) {
  await preflight();
  const stack = { workdir: null, stub: null, api: null, supabaseStarted: false };
  try {
    stack.workdir = await createWorkdir();
    stack.runToken = randomUUID();
    stack.stub = await startStub(stack.runToken, onStop);
    writeState(stack);
    stack.supabaseStarted = true;
    await buildDatabase(stack.workdir);
    await warnOnClockSkew();
    stack.api = await startApi(stack.workdir, await readKeys(stack.workdir), stack.stub.port);
    await verifyApi(stack.api, stack.stub);
    writeState(stack);
    log(`Ready: API ${stack.api.url}, Supabase ${SUPABASE_URL}, AI stub on port ${stack.stub.port}.`);
    return stack;
  } catch (error) {
    await stopStack(stack);
    throw error;
  }
}

function writeState(stack) {
  fs.writeFileSync(STATE_FILE, JSON.stringify({
    supervisorPid: process.pid,
    runToken: stack.runToken,
    stubPort: stack.stub.port,
    workdir: stack.workdir,
    apiUrl: stack.api?.url ?? null,
    apiPid: stack.api?.child.pid ?? null,
  }, null, 2), { mode: 0o600 });
}

async function removeSupabase(workdir) {
  // --no-backup deletes the volumes. The project id in the workdir's config limits it to this project.
  const args = workdir && fs.existsSync(path.join(workdir, 'supabase', 'config.toml'))
    ? ['stop', '--no-backup', '--workdir', workdir]
    : ['stop', '--no-backup', '--project-id', PROJECT_ID];
  await supabase(args);
  const left = await harnessResources();
  if (left.containers.length || left.volumes.length) {
    throw new Error(`Still present after stop: ${[...left.containers, ...left.volumes].join(', ')}`);
  }
}

function removeWorkdir(workdir) {
  if (workdir && path.basename(workdir).startsWith('pf-e2e-live-')) {
    fs.rmSync(workdir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** Browser sessions saved by the Playwright setup project; worthless once the stack is gone. */
const removeSessions = () => fs.rmSync(path.join(FRONTEND, 'e2e', '.auth', 'live'), { recursive: true, force: true });

async function stopStack(stack) {
  if (stack.stopping) return stack.stopping;
  stack.stopping = (async () => {
    log('Cleaning up…');
    const problems = [];
    const attempt = async (step) => { try { await step(); } catch (error) { problems.push(error.message); } };
    await attempt(() => killApi(stack.api));
    if (stack.supabaseStarted) await attempt(() => removeSupabase(stack.workdir));
    stack.stub?.close();
    await attempt(() => removeWorkdir(stack.workdir));
    await attempt(removeSessions);
    if (problems.length) throw new Error(`Cleanup was incomplete:\n${redact(problems.join('\n'))}`);
    fs.rmSync(STATE_FILE, { force: true });
    log('Clean: the disposable stack, its volumes and its files are gone.');
  })();
  return stack.stopping;
}

// ── Tests ───────────────────────────────────────────────────────────────────

let playwright = null;

async function runPlaywright(state, project, args) {
  const keys = await readKeys(state.workdir);
  log(`Running Playwright project "${project}"…`);
  return new Promise((resolve, reject) => {
    playwright = spawn(process.execPath, [
      path.join(FRONTEND, 'node_modules', '@playwright', 'test', 'cli.js'),
      'test', '-c', 'playwright.live.config.ts', `--project=${project}`,
      // One folder per phase: Playwright empties its output folder, which would drop the other's traces.
      `--output=${path.join('test-results', project)}`, ...args,
    ], {
      cwd: FRONTEND,
      stdio: 'inherit',
      env: cleanEnv({
        VITE_SUPABASE_URL: SUPABASE_URL,
        VITE_SUPABASE_ANON_KEY: keys.anonKey,
        VITE_API_URL: state.apiUrl,
        VITE_AI_CHAT_ENABLED: 'false',
        SUPABASE_SERVICE_ROLE_KEY: keys.serviceRoleKey,
        PLAYWRIGHT_HTML_OUTPUT_DIR: path.join('playwright-report', project),
      }),
    });
    playwright.on('error', reject);
    playwright.on('close', (code) => { playwright = null; resolve(code ?? 1); });
  });
}

/** Runs every file even after a failure, so one run reports everything that is wrong. */
async function runAccessTests() {
  let failed = 0;
  for (const name of ACCESS_TESTS) {
    try {
      await runSqlFile(`tests/${name}`);
      log(`SQL access test passed: ${name}`);
    } catch (error) {
      failed = 1;
      log(`SQL access test FAILED: ${name}\n${error.message}`);
    }
  }
  return failed;
}

/** SQL first, on a database no journey has touched. The expiry journey needs its own Auth setting, so it is last. */
async function runPhases(state, phase, args) {
  let failed = 0;
  if (phase === 'sql' || phase === 'all') failed = await runAccessTests();
  if (phase === 'journeys' || phase === 'all') {
    await setJwtExpiry(state.workdir, DEFAULT_JWT_EXPIRY);
    if (await runPlaywright(state, 'journeys', args)) failed = 1;
  }
  if (phase === 'expiry' || phase === 'all') {
    await setJwtExpiry(state.workdir, SHORT_JWT_EXPIRY);
    if (await runPlaywright(state, 'session-expiry', args)) failed = 1;
  }
  return failed;
}

// ── Commands ────────────────────────────────────────────────────────────────

function onSignals(handler) {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
    try { process.on(signal, handler); } catch { /* not available on this platform */ }
  }
}

async function commandRun(args) {
  let stack = null;
  let interrupted = false;
  const interrupt = () => {
    if (interrupted) return;
    interrupted = true;
    log('Interrupted; stopping after cleanup.');
    playwright?.kill();
    // Before the stack is up, startStack's own failure path cleans up once the current step ends.
    stack?.api?.child.kill();
  };
  onSignals(interrupt);
  stack = await startStack(interrupt);
  try {
    if (interrupted) return 130;
    const code = await runPhases({ workdir: stack.workdir, apiUrl: stack.api.url }, 'all', args);
    const aiCalls = Object.entries(stack.stub.calls).map(([route, count]) => `${route} ${count}`).join(', ');
    log(`Calls answered by the AI stub: ${aiCalls || 'none'}.`);
    if (code) log(`Last API output:\n${stack.api.output.slice(-25).join('\n')}`);
    return interrupted ? 130 : code;
  } finally {
    await stopStack(stack);
  }
}

async function commandUp() {
  let stop;
  const stopped = new Promise((resolve) => { stop = resolve; });
  onSignals(stop);
  const stack = await startStack(stop);
  stack.api.child.once('close', () => { if (!stack.stopping) { log('The API stopped by itself.'); stop(); } });
  log('Keep this running. In another terminal: `node scripts/e2e-live.mjs test`, and `… stop` to finish.');
  await stopped;
  await stopStack(stack);
  return 0;
}

async function commandTest(phase, args) {
  const state = readState();
  if (!state?.apiUrl || !isAlive(state.supervisorPid)) {
    throw new Refused('No live stack is running. Start one with `node scripts/e2e-live.mjs up`.');
  }
  return runPhases(state, phase, args);
}

async function commandStop(leftovers) {
  const state = readState();
  if (state && isAlive(state.supervisorPid)) {
    const asked = await fetch(`http://127.0.0.1:${state.stubPort}/__e2e/stop`, {
      method: 'POST', headers: { 'X-E2E-Run': state.runToken },
    }).then((r) => r.status === 202, () => false);
    if (asked) {
      log('Asked the running stack to stop…');
      for (let i = 0; i < 180; i += 1) {
        if (!fs.existsSync(STATE_FILE)) { log('Stopped.'); return 0; }
        await sleep(1_000);
      }
      throw new Error('The running stack did not finish stopping within 3 minutes');
    }
  }
  if (!state && !leftovers) {
    const { containers, volumes } = await harnessResources();
    if (!containers.length && !volumes.length) { log('Nothing to stop.'); return 0; }
    throw new Refused(
      `A ${PROJECT_ID} stack exists that this script has no record of (${[...containers, ...volumes].join(', ')}). ` +
      'If nobody is using it, add --leftovers.');
  }
  // The supervisor is gone. Kill its API only when the recorded process still answers on the recorded URL.
  if (state?.apiPid && isAlive(state.apiPid)) {
    const answers = await fetch(`${state.apiUrl}/api/e2e-live-readiness`).then((r) => r.status === 404, () => false);
    if (answers) process.kill(state.apiPid);
  }
  await removeSupabase(state?.workdir);
  removeWorkdir(state?.workdir);
  removeSessions();
  fs.rmSync(STATE_FILE, { force: true });
  log('Stopped, and its volumes are deleted.');
  return 0;
}

function usage() {
  console.log('Usage: node scripts/e2e-live.mjs <run|up|test|stop> [--phase sql|journeys|expiry|all] [--leftovers] [-- <playwright args>]');
  return 2;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const split = rest.indexOf('--');
  const options = split === -1 ? rest : rest.slice(0, split);
  const passThrough = split === -1 ? [] : rest.slice(split + 1);
  const known = new Set(['--phase', '--leftovers', 'sql', 'journeys', 'expiry', 'all']);
  if (options.some((option) => !known.has(option))) return usage();
  const phase = options.includes('--phase') ? options[options.indexOf('--phase') + 1] : 'all';
  if (!['sql', 'journeys', 'expiry', 'all'].includes(phase)) return usage();
  switch (command) {
    case 'run': return commandRun(passThrough);
    case 'up': return commandUp();
    case 'test': return commandTest(phase, passThrough);
    case 'stop': return commandStop(options.includes('--leftovers'));
    default: return usage();
  }
}

main().then((code) => process.exit(code), (error) => {
  console.error(`[e2e-live] ${error instanceof Refused ? 'Refused: ' : ''}${redact(error.message)}`);
  process.exit(error instanceof Refused ? 3 : 1);
});
