import type { GitHubRequest } from './connection.ts';

const MAX_ENTRIES = 400;

interface Kept {
  etag: string;
  data: unknown;
}

export type ConditionalCache = Map<string, Kept>;

function keep(cache: ConditionalCache, path: string, kept: Kept): void {
  cache.delete(path);
  cache.set(path, kept);
  const oldest = cache.size > MAX_ENTRIES ? cache.keys().next().value : undefined;
  if (oldest !== undefined) cache.delete(oldest);
}

export function conditional(request: GitHubRequest, cache: ConditionalCache): GitHubRequest {
  return async (method, path, body, headers) => {
    if (method !== 'GET' || /\/pulls\/\d+\/files(?:\?|$)/.test(path))
      return request(method, path, body, headers);
    const known = cache.get(path);
    const asked = known ? { ...headers, 'if-none-match': known.etag } : headers;
    const response = await request(method, path, body, asked);
    if (response.status === 304 && known) {
      keep(cache, path, known);
      return { status: 200, data: known.data, header: response.header };
    }
    const etag = response.header('etag');
    if (response.status === 200 && etag) keep(cache, path, { etag, data: response.data });
    else cache.delete(path);
    return response;
  };
}
