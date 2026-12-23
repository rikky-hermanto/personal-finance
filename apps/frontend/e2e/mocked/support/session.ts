import type { Session } from '@supabase/supabase-js';

// Must match the env in playwright.config.ts. Nothing listens on either port.
export const FAKE_API_URL = 'http://127.0.0.1:55998';
export const FAKE_SUPABASE_URL = 'http://127.0.0.1:55999';

// supabase-js derives its default key from the first label of the URL's hostname: 127.0.0.1 gives "127".
export const SESSION_STORAGE_KEY = `sb-${new URL(FAKE_SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

const EXPIRES_AT = Date.UTC(2099, 0, 1) / 1000;
const USER_ID = '00000000-0000-4000-8000-000000000001';

export const FAKE_USER: Session['user'] = {
  id: USER_ID,
  aud: 'authenticated',
  role: 'authenticated',
  email: 'owner@example.test',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
};

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A signed-in session. The token is JWT-shaped but unsigned, so no real server would accept it. */
export const fakeSession = (): Session => ({
  access_token: [
    encode({ alg: 'HS256', typ: 'JWT' }),
    encode({ sub: USER_ID, role: 'authenticated', aud: 'authenticated', exp: EXPIRES_AT }),
    'not-a-signature',
  ].join('.'),
  refresh_token: 'fake-refresh-token',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: EXPIRES_AT,
  user: FAKE_USER,
});

/** Playwright storage state holding the fake session, for the origin the app is served from. */
export const signedInStorage = (appOrigin: string) => ({
  cookies: [],
  origins: [{
    origin: appOrigin,
    localStorage: [{ name: SESSION_STORAGE_KEY, value: JSON.stringify(fakeSession()) }],
  }],
});
