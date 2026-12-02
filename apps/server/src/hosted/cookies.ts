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

export interface SignInAttempt {
  state: string;
  nonce: string;
  codeVerifier: string;
}

const ATTEMPT = new RegExp(
  `(?:^|;)\\s*${SIGN_IN_COOKIE}=([A-Za-z0-9_-]{43})\\.([A-Za-z0-9_-]{43})\\.([A-Za-z0-9_-]{43})\\s*(?:;|$)`,
);

export function signInAttemptOf(cookieHeader: string | undefined): SignInAttempt | null {
  const match = ATTEMPT.exec(cookieHeader ?? '');
  if (!match) return null;
  return { state: match[1]!, nonce: match[2]!, codeVerifier: match[3]! };
}

export function signInCookie(attempt: SignInAttempt | null): string {
  const value = attempt ? `${attempt.state}.${attempt.nonce}.${attempt.codeVerifier}` : '';
  return cookie(SIGN_IN_COOKIE, value, attempt ? SIGN_IN_TTL_SECONDS : 0);
}
