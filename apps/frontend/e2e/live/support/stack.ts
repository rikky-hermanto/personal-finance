import { randomUUID } from 'node:crypto';
import { requireDisposableStack } from './guard';

/**
 * Server-side helpers for live specs. They use Node's `fetch`, not Playwright's `request`, so the
 * service-role key never ends up in a trace. `scripts/e2e-live.mjs` supplies the environment.
 */
const { supabaseUrl, apiUrl } = requireDisposableStack(process.env);
export { apiUrl };

const requireEnv = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Run live specs through scripts/e2e-live.mjs.`);
  return value;
};

async function send<T>(url: string, init: RequestInit, what: string): Promise<T> {
  const response = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...init.headers } });
  const text = await response.text();
  if (!response.ok) throw new Error(`${what} failed: HTTP ${response.status} ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : null) as T;
}

const asAdmin = (): Record<string, string> => {
  const key = requireEnv('SUPABASE_SERVICE_ROLE_KEY');
  return { apikey: key, Authorization: `Bearer ${key}` };
};

export type LiveUser = { id: string; email: string; password: string };

/** A new, confirmed user that owns nothing. Public signup is off, so only the admin API can do this. */
export async function createUser(label: string): Promise<LiveUser> {
  const email = `e2e-${label}-${randomUUID()}@example.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const { id } = await send<{ id: string }>(`${supabaseUrl}/auth/v1/admin/users`, {
    method: 'POST',
    headers: asAdmin(),
    body: JSON.stringify({ email, password, email_confirm: true }),
  }, 'Creating a user');
  return { id, email, password };
}

/** One income row dated now, written straight to the disposable database. */
export async function seedTransaction(user: LiveUser, description: string): Promise<void> {
  await send(`${supabaseUrl}/rest/v1/transactions`, {
    method: 'POST',
    headers: asAdmin(),
    body: JSON.stringify({
      user_id: user.id, date: new Date().toISOString(), description, remarks: '', flow: 'CR',
      type: 'Income', category: 'Test', amount_idr: 100, currency: 'IDR',
    }),
  }, 'Seeding a transaction');
}

/** A session of its own, separate from any browser session of the same user. */
export async function accessToken(user: LiveUser): Promise<string> {
  const session = await send<{ access_token: string }>(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: requireEnv('VITE_SUPABASE_ANON_KEY') },
    body: JSON.stringify({ email: user.email, password: user.password }),
  }, 'Signing in');
  return session.access_token;
}

/** Imports one row through the real API, as that user. */
export async function submitTransaction(token: string, description: string): Promise<void> {
  const result = await send<{ insertedCount: number }>(`${apiUrl}/api/transactions/submit`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      requestId: randomUUID(),
      transactions: [{
        date: new Date().toISOString(), description, remarks: '', flow: 'CR', type: 'Income', category: 'Test',
        accountId: null, accountName: '', amountIdr: 1, currency: 'IDR',
      }],
    }),
  }, 'Submitting a transaction');
  if (result.insertedCount !== 1) throw new Error(`Expected one inserted row, got ${result.insertedCount}`);
}

/**
 * The guard sees only URLs. This proves that the API behind VITE_API_URL reads the disposable database:
 * a random marker written there must come back through the API, for a user that exists only there.
 */
export async function verifyApiUsesDisposableDatabase(): Promise<void> {
  const user = await createUser('identity');
  const marker = `E2E identity ${randomUUID()}`;
  await seedTransaction(user, marker);
  const page = await send<{ items: { description: string }[] }>(`${apiUrl}/api/transactions?page=1&pageSize=5`, {
    headers: { Authorization: `Bearer ${await accessToken(user)}` },
  }, 'Reading the identity marker through the API');
  if (page.items.length !== 1 || page.items[0].description !== marker) {
    throw new Error('Live e2e refused: the API at VITE_API_URL does not read the disposable database.');
  }
}
