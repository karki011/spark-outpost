import { tokenIn } from '../remote/session.ts';
import { SESSION_MAX_SECONDS, SIGN_IN_TTL_SECONDS } from './store.ts';

const SESSION_COOKIE = '__Host-spark-session';
const SIGN_IN_COOKIE = '__Host-spark-sign-in';

function cookie(name: string, value: string, maxAge: number): string {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export function sessionTokenOf(cookieHeader: string | undefined): string | null {
  return tokenIn(cookieHeader, SESSION_COOKIE);
}

export function sessionCookie(token: string | null): string {
  return cookie(SESSION_COOKIE, token ?? '', token ? SESSION_MAX_SECONDS : 0);
}

export function signInStateOf(cookieHeader: string | undefined): string | null {
  return tokenIn(cookieHeader, SIGN_IN_COOKIE);
}

export function signInCookie(state: string | null): string {
  return cookie(SIGN_IN_COOKIE, state ?? '', state ? SIGN_IN_TTL_SECONDS : 0);
}
