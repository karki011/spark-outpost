import { HOSTED_APP_CALLBACK_PATH } from '@spark-outpost/contracts';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]']);
const PORT = /^[1-9][0-9]{3,4}$/;

export function loopbackRedirectOf(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' || !LOOPBACK_HOSTS.has(url.hostname)) return null;
  if (!PORT.test(url.port) || Number(url.port) > 65_535) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== HOSTED_APP_CALLBACK_PATH) return null;
  const canonical = `http://${url.hostname}:${url.port}${HOSTED_APP_CALLBACK_PATH}`;
  return canonical === value ? canonical : null;
}

export function redirectWith(redirectUri: string, params: Record<string, string>): string {
  return `${redirectUri}?${new URLSearchParams(params).toString()}`;
}
