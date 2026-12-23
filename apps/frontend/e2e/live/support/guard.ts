/**
 * Live specs reset transactions and delete rules, so they may only run against the disposable
 * PF-S08 stack. The normal local stack holds the owner's real data. Checked when the config loads,
 * before Playwright starts a server or sends a request.
 */
const DISPOSABLE_SUPABASE_PORT = '55421';
const NORMAL_STACK_PORTS = ['7208', '7209', '8080', '54321'];

type Env = Record<string, string | undefined>;

function loopbackUrl(env: Env, name: string): URL {
  const value = env[name];
  if (!value) throw new Error(`Live e2e refused: ${name} is not set. Start the disposable stack first.`);
  const url = new URL(value);
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
    throw new Error(`Live e2e refused: ${name} is not a loopback address.`);
  }
  if (NORMAL_STACK_PORTS.includes(url.port)) {
    throw new Error(`Live e2e refused: ${name} uses port ${url.port}, which belongs to the normal stack.`);
  }
  return url;
}

export function requireDisposableStack(env: Env) {
  const supabase = loopbackUrl(env, 'VITE_SUPABASE_URL');
  if (supabase.port !== DISPOSABLE_SUPABASE_PORT) {
    throw new Error(`Live e2e refused: Supabase must be the disposable stack on port ${DISPOSABLE_SUPABASE_PORT}.`);
  }
  return { supabaseUrl: supabase.origin, apiUrl: loopbackUrl(env, 'VITE_API_URL').origin };
}
