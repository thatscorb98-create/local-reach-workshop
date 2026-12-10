// Sign-in for the phone dashboard: one magic link, no password. The session is
// kept on the phone so the page opens signed in. The anon key is public by
// design; the database rules, not this file, decide what a signed-in owner can
// write.
// Vite fills import.meta.env in the browser build. The rule tests run in Node,
// where it does not exist, so guard the read.
const ENV: Record<string, string | undefined> =
  typeof import.meta.env === 'undefined' ? {} : (import.meta.env as Record<string, string | undefined>);
const URL_BASE = (ENV.VITE_SUPABASE_URL ?? ENV.SUPABASE_URL ?? '').trim().replace(/\/$/, '');
const ANON_KEY = (ENV.VITE_SUPABASE_ANON_KEY ?? ENV.SUPABASE_ANON_KEY ?? '').trim();
const STORE_KEY = 'lrw.session.v1';

export interface Session {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  email: string;
}

export function dashConfigured(): boolean {
  return Boolean(URL_BASE && ANON_KEY);
}

export function dashUrl(): string {
  return URL_BASE;
}

export function dashKey(): string {
  return ANON_KEY;
}

function headers(): Record<string, string> {
  return { apikey: ANON_KEY, 'content-type': 'application/json' };
}

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    if (!parsed?.access_token || !parsed?.refresh_token) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(session: Session | null): void {
  try {
    if (session) localStorage.setItem(STORE_KEY, JSON.stringify(session));
    else localStorage.removeItem(STORE_KEY);
  } catch {
    // A phone in private mode keeps the session for this visit only.
  }
}

// The link arrives with the tokens after the #. Read them once, keep them, then
// put the page back on its own route so the tokens leave the address bar.
export function takeLinkTokens(): { session: Session | null; error: string | null } {
  const raw = window.location.hash.replace(/^#/, '');
  if (!raw.includes('access_token=') && !raw.includes('error_description=')) return { session: null, error: null };
  const params = new URLSearchParams(raw);
  const error = params.get('error_description') ?? params.get('error');
  const access = params.get('access_token');
  const refresh = params.get('refresh_token');
  const expires = Number(params.get('expires_in') ?? 3600);
  history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/app/today`);
  if (error) return { session: null, error: decodeURIComponent(error.replace(/\+/g, ' ')) };
  if (!access || !refresh) return { session: null, error: 'That link did not carry a sign-in. Send a new one.' };
  const session: Session = {
    access_token: access,
    refresh_token: refresh,
    expires_at: Date.now() + Math.max(60, expires) * 1000,
    email: '',
  };
  return { session, error: null };
}

export async function sendMagicLink(email: string): Promise<void> {
  if (!dashConfigured()) throw new Error('The database is not set up for this page.');
  // The address must match the allowed redirect list exactly, so send the bare
  // origin with no trailing slash. The tokens are added after the # either way.
  const redirect = window.location.origin;
  const res = await fetch(`${URL_BASE}/auth/v1/otp`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({
      email,
      create_user: true,
      redirect_to: redirect,
      gotrue_meta_security: {},
      options: { email_redirect_to: redirect },
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Could not send the link (${res.status}). ${body.slice(0, 140)}`);
  }
}

async function fetchUser(accessToken: string): Promise<string> {
  const res = await fetch(`${URL_BASE}/auth/v1/user`, {
    headers: { apikey: ANON_KEY, authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return '';
  const body = (await res.json()) as { email?: string };
  return body.email ?? '';
}

// A fresh access token when the old one has aged out. The refresh token is the
// only long-lived part, and it stays on this phone.
export async function refreshSession(session: Session): Promise<Session | null> {
  const res = await fetch(`${URL_BASE}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number };
  if (!body.access_token) return null;
  const next: Session = {
    access_token: body.access_token,
    refresh_token: body.refresh_token ?? session.refresh_token,
    expires_at: Date.now() + Math.max(60, body.expires_in ?? 3600) * 1000,
    email: session.email,
  };
  saveSession(next);
  return next;
}

// The session to use right now, with the owner's address filled in from the
// auth server the first time.
export async function activeSession(): Promise<Session | null> {
  let session = loadSession();
  if (!session) return null;
  if (!session.email) {
    const email = await fetchUser(session.access_token);
    if (!email) return null;
    session = { ...session, email };
    saveSession(session);
  }
  if (Date.now() > session.expires_at - 60_000) {
    const next = await refreshSession(session);
    if (!next) {
      saveSession(null);
      return null;
    }
    return next;
  }
  return session;
}

export async function signOut(): Promise<void> {
  const session = loadSession();
  saveSession(null);
  if (!session || !dashConfigured()) return;
  await fetch(`${URL_BASE}/auth/v1/logout`, {
    method: 'POST',
    headers: { ...headers(), authorization: `Bearer ${session.access_token}` },
  }).catch(() => {});
}
