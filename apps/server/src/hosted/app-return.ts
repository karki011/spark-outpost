import { HOSTED_APP_CONNECT_PAGE } from '@spark-outpost/contracts';
import { tokenIn } from '../remote/session.ts';
import { SIGN_IN_PATH } from './access.ts';
import { SIGN_IN_TTL_SECONDS } from './store.ts';

const RETURN_COOKIE = '__Host-spark-return';
const REQUEST_ID = /^[A-Za-z0-9_-]{43}$/;

export function appReturnCookie(requestId: string | null): string {
  const maxAge = requestId ? SIGN_IN_TTL_SECONDS : 0;
  return `${RETURN_COOKIE}=${requestId ?? ''}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export function appReturnPathOf(cookieHeader: string | undefined): string | null {
  const requestId = tokenIn(cookieHeader, RETURN_COOKIE);
  return requestId && REQUEST_ID.test(requestId) ? `${HOSTED_APP_CONNECT_PAGE}${requestId}` : null;
}

export function returnRequestOf(value: unknown): string | null {
  return typeof value === 'string' && REQUEST_ID.test(value) ? value : null;
}

export function signInPathFrom(pagePath: string): string {
  if (!pagePath.startsWith(HOSTED_APP_CONNECT_PAGE)) return SIGN_IN_PATH;
  const requestId = returnRequestOf(pagePath.slice(HOSTED_APP_CONNECT_PAGE.length));
  return requestId ? `${SIGN_IN_PATH}?request=${requestId}` : SIGN_IN_PATH;
}
