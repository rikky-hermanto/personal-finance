import type { BrowserContext, Route, WebSocketRoute } from '@playwright/test';
import { FAKE_API_URL, FAKE_SUPABASE_URL, FAKE_USER, fakeSession } from './session';

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** A request the app made. `body` is parsed JSON, the raw text when it is not JSON, or null. */
export interface ApiCall {
  method: string;
  path: string;
  query: URLSearchParams;
  /** Values of the `:name` segments in the stub's path. */
  params: Record<string, string>;
  body: unknown;
}

/** A response with a chosen status. Without a body it is sent empty. */
export class Reply {
  constructor(readonly status: number, readonly body?: unknown) {}
}

export const reply = (status: number, body?: unknown) => new Reply(status, body);

type Responder<T> = T | Reply | ((call: ApiCall) => T | Reply | Promise<T | Reply>);

export interface Stub {
  /** Requests this stub answered, oldest first. */
  readonly calls: ApiCall[];
}

interface Entry {
  server: string;
  method: string;
  path: string;
  respond: Responder<unknown>;
  calls: ApiCall[];
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*, authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
};

function matchPath(pattern: string, path: string): Record<string, string> | null {
  const want = pattern.split('/');
  const got = path.split('/');
  if (want.length !== got.length) return null;
  const params: Record<string, string> = {};
  for (const [i, segment] of want.entries()) {
    if (segment.startsWith(':')) params[segment.slice(1)] = decodeURIComponent(got[i]);
    else if (segment !== got[i]) return null;
  }
  return params;
}

function parseBody(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * Stands in for the .NET API and Supabase. Paths are matched without the query string, and `:name` matches one
 * segment. When two stubs match, the newest wins, so a test can override a shared sample.
 */
export class FakeApi {
  private readonly entries: Entry[] = [];
  private readonly missing = new Set<string>();
  private readonly channels: { ws: WebSocketRoute; topic: string; tables: string[] }[] = [];

  get<T>(path: string, respond: Responder<T>) { return this.stub('GET', path, respond); }
  post<T>(path: string, respond: Responder<T>) { return this.stub('POST', path, respond); }
  put<T>(path: string, respond: Responder<T>) { return this.stub('PUT', path, respond); }
  patch<T>(path: string, respond: Responder<T>) { return this.stub('PATCH', path, respond); }
  delete<T>(path: string, respond: Responder<T>) { return this.stub('DELETE', path, respond); }

  stub<T>(method: Method, path: string, respond: Responder<T>, server = FAKE_API_URL): Stub {
    if (!path.startsWith('/') || path.includes('?')) {
      throw new Error(`Stub path must start with "/" and have no query string: ${path}`);
    }
    const entry: Entry = { server, method, path, respond, calls: [] };
    this.entries.unshift(entry);
    return entry;
  }

  /** Same as the methods above, for Supabase paths such as `/auth/v1/token`. */
  supabase<T>(method: Method, path: string, respond: Responder<T>): Stub {
    return this.stub(method, path, respond, FAKE_SUPABASE_URL);
  }

  /** Throws when the app made a request nobody stubbed. The `api` fixture calls this after every test. */
  assertNoUnstubbedRequests() {
    if (this.missing.size === 0) return;
    const list = [...this.missing].map((request) => `  ${request}`).join('\n');
    throw new Error(`The app made requests with no stub:\n${list}\nStub them in the test, e.g. api.get('/api/…', data).`);
  }

  async handle(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });

    for (const entry of this.entries) {
      if (entry.server !== url.origin || entry.method !== method) continue;
      const params = matchPath(entry.path, url.pathname);
      if (!params) continue;
      const call: ApiCall = { method, path: url.pathname, query: url.searchParams, params, body: parseBody(request.postData()) };
      entry.calls.push(call);
      const result = typeof entry.respond === 'function' ? await entry.respond(call) : entry.respond;
      const { status, body } = result instanceof Reply ? result : new Reply(200, result);
      return body === undefined
        ? route.fulfill({ status, headers: CORS })
        : route.fulfill({ status, headers: CORS, json: body });
    }

    const known = url.origin === FAKE_API_URL || url.origin === FAKE_SUPABASE_URL;
    const target = known ? url.pathname : `${url.origin}${url.pathname}`;
    this.missing.add(`${method} ${target}`);
    return route.fulfill({ status: 501, headers: CORS, json: { error: `No stub for ${method} ${target}` } });
  }

  handleSocket(ws: WebSocketRoute) {
    const url = new URL(ws.url());
    if (url.port !== new URL(FAKE_SUPABASE_URL).port || url.pathname !== '/realtime/v1/websocket') {
      this.missing.add(`WEBSOCKET ${url.origin}${url.pathname}`);
      void ws.close();
      return;
    }
    ws.onMessage((message) => this.answerRealtime(ws, message.toString()));
  }

  /** True once the app has joined a Realtime channel that listens to this table. */
  isListeningTo(table: string) {
    return this.channels.some((channel) => channel.tables.includes(table));
  }

  /** Sends a Realtime INSERT event to every channel listening to the table. */
  sendInsert(table: string, record: Record<string, unknown>) {
    if (!this.isListeningTo(table)) throw new Error(`The app is not listening to "${table}".`);
    const data = { schema: 'public', table, type: 'INSERT', commit_timestamp: '2026-10-05T05:00:00Z', columns: [], record, errors: null };
    for (const { ws, topic, tables } of this.channels) {
      const ids = tables.flatMap((name, id) => (name === table ? [id + 1] : []));
      if (ids.length > 0) ws.send(JSON.stringify([null, null, topic, 'postgres_changes', { ids, data }]));
    }
  }

  /**
   * Accepts every channel join, heartbeat and leave. Messages are Phoenix frames:
   * [join_ref, ref, topic, event, payload]. A join must echo the client's postgres_changes filters with ids,
   * counted from 1: supabase-js drops events for id 0.
   */
  private answerRealtime(ws: WebSocketRoute, message: string) {
    const [joinRef, ref, topic, event, payload] = JSON.parse(message) as [string, string, string, string, JoinPayload];
    if (event === 'access_token') return;
    const filters = event === 'phx_join' ? payload.config?.postgres_changes ?? [] : [];
    const response = event === 'phx_join' ? { postgres_changes: filters.map((filter, id) => ({ ...filter, id: id + 1 })) } : {};
    ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]));

    const joined = this.channels.findIndex((channel) => channel.ws === ws && channel.topic === topic);
    if (joined >= 0 && (event === 'phx_leave' || event === 'phx_join')) this.channels.splice(joined, 1);
    if (event === 'phx_join') this.channels.push({ ws, topic, tables: filters.map((filter) => filter.table) });
  }
}

interface JoinPayload { config?: { postgres_changes?: { table: string }[] } }

/** Routes everything outside the app's own origin to a new FakeApi, with the Supabase auth calls stubbed. */
export async function installFakeApi(context: BrowserContext, appOrigin: string): Promise<FakeApi> {
  const api = new FakeApi();
  api.supabase('POST', '/auth/v1/token', fakeSession);
  api.supabase('GET', '/auth/v1/user', FAKE_USER);
  api.supabase('POST', '/auth/v1/logout', reply(204));

  const appHost = new URL(appOrigin).host;
  await context.route((url) => url.protocol.startsWith('http') && url.host !== appHost, (route) => api.handle(route));
  // Web fonts are decoration; an empty sheet keeps tests off the network.
  await context.route('https://fonts.googleapis.com/**', (route) => route.fulfill({ contentType: 'text/css', body: '' }));
  await context.routeWebSocket((url) => url.host !== appHost, (ws) => api.handleSocket(ws));
  return api;
}
