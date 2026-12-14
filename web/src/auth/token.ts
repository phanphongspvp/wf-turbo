import type { AuthUser } from '../api/types';

const SESSION_KEY = 'wf.session';

interface Session {
  accessToken: string;
  user: AuthUser;
}

function read(): Session | null {
  const raw = localStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Session>;
    if (!parsed.accessToken || !parsed.user) return null;
    return { accessToken: parsed.accessToken, user: parsed.user };
  } catch {
    return null;
  }
}

function tokenExpiry(token: string): number | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    const parsed = JSON.parse(atob(padded)) as { exp?: unknown };
    return typeof parsed.exp === 'number' ? parsed.exp * 1000 : null;
  } catch {
    return null;
  }
}

export const tokenStore = {
  get(): string | null {
    return read()?.accessToken ?? null;
  },

  user(): AuthUser | null {
    return read()?.user ?? null;
  },

  set(accessToken: string, user: AuthUser): void {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ accessToken, user }));
  },

  clear(): void {
    localStorage.removeItem(SESSION_KEY);
  },

  isValid(): boolean {
    const token = read()?.accessToken;
    if (!token) return false;
    const expiry = tokenExpiry(token);
    return expiry !== null && expiry > Date.now();
  },
};
