const GITHUB_AVATARS = 'avatars.githubusercontent.com';
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const MAX_BYTES = 256 * 1024;
const MAX_CACHED = 500;
const KEEP_MS = 24 * 60 * 60_000;
const RETRY_MS = 10 * 60_000;
const TIMEOUT_MS = 10_000;

export interface Avatar {
  type: string;
  body: Buffer;
}

interface Cached {
  at: number;
  avatar: Avatar | null;
}

export interface AvatarDeps {
  fetch: typeof fetch;
  now?: (() => number) | undefined;
}

const cached = new Map<string, Cached>();

export function allowedAvatarUrl(url: string, pullHost: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const own = pullHost.toLowerCase();
  return host === GITHUB_AVATARS || host === own || host === `avatars.${own}` ? parsed : null;
}

async function download(deps: AvatarDeps, url: URL): Promise<Avatar | null> {
  const response = await deps.fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { Accept: 'image/*' },
  });
  if (response.status !== 200) return null;
  const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!IMAGE_TYPES.has(type)) return null;
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > MAX_BYTES || !response.body) return null;
  const body = await readUpTo(response.body, MAX_BYTES);
  return body && body.length > 0 ? { type, body } : null;
}

async function readUpTo(stream: ReadableStream<Uint8Array>, limit: number): Promise<Buffer | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
}

function remember(key: string, entry: Cached): void {
  cached.delete(key);
  cached.set(key, entry);
  while (cached.size > MAX_CACHED) cached.delete(cached.keys().next().value!);
}

export async function avatarImage(
  deps: AvatarDeps,
  url: string,
  pullHost: string,
): Promise<Avatar | null> {
  const allowed = allowedAvatarUrl(url, pullHost);
  if (!allowed) return null;
  const now = deps.now?.() ?? Date.now();
  const key = allowed.href;
  const hit = cached.get(key);
  if (hit && now - hit.at < (hit.avatar ? KEEP_MS : RETRY_MS)) return hit.avatar;
  const avatar = await download(deps, allowed).catch(() => null);
  remember(key, { at: now, avatar });
  return avatar;
}

export function forgetAvatars(): void {
  cached.clear();
}
