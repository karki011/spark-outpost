const LINES: readonly (readonly [string, string])[] = [
  ['ERR_CONNECTION_REFUSED', 'Nothing is answering at this address.'],
  ['ERR_NAME_NOT_RESOLVED', 'This address couldn’t be found. Check the spelling.'],
  ['ERR_INTERNET_DISCONNECTED', 'This computer is offline.'],
  ['ERR_NETWORK_CHANGED', 'The network changed while the page was loading.'],
  ['ERR_CONNECTION_TIMED_OUT', 'The site took too long to answer.'],
  ['ERR_TIMED_OUT', 'The site took too long to answer.'],
  ['ERR_CONNECTION_RESET', 'The connection was dropped.'],
  ['ERR_CONNECTION_CLOSED', 'The connection was dropped.'],
  ['ERR_TOO_MANY_REDIRECTS', 'The site kept redirecting.'],
  ['ERR_CERT_', 'The site’s certificate isn’t trusted, so the connection isn’t private.'],
  ['ERR_SSL_', 'A secure connection to the site couldn’t be made.'],
];

export interface LoadError {
  line: string;
  code: string | null;
}

export function loadError(error: string): LoadError {
  const code = /\bERR_[A-Z_]+\b/.exec(error)?.[0] ?? null;
  const known = code ? LINES.find(([prefix]) => code.startsWith(prefix)) : undefined;
  return known ? { line: known[1], code } : { line: error, code: null };
}
