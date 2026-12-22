import {
  acpRegistryEntrySchema,
  acpRegistryIndexSchema,
  type AcpRegistryEntry,
} from '@spark-outpost/contracts';
import { loadRegistryCache, saveRegistryCache } from '../persistence/acp-registry-cache.ts';
import type { CachedRegistry } from '../persistence/acp-registry-cache.ts';
import type { Queryable } from '../persistence/db.ts';

export const ACP_REGISTRY_URL =
  'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json';

const REFRESH_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_BYTES = 4 * 1024 * 1024;

export type RegistryFetch = (url: string, init: RequestInit) => Promise<Response>;

export interface RegistryCache {
  load(url: string): Promise<CachedRegistry | null>;
  save(url: string, cached: CachedRegistry): Promise<void>;
}

export interface RegistryDeps {
  fetch?: RegistryFetch;
  now?: () => number;
  url?: string;
  cache?: RegistryCache;
}

export interface RegistrySnapshot {
  entries: readonly AcpRegistryEntry[];
  fetchedAt: Date;
  stale: boolean;
}

export interface AcpRegistry {
  readonly url: string;
  snapshot(options?: { retry?: boolean }): Promise<RegistrySnapshot | null>;
  entries(): Promise<readonly AcpRegistryEntry[] | null>;
}

export function databaseRegistryCache(db: Queryable): RegistryCache {
  return {
    load: (url) => loadRegistryCache(db, url),
    save: (url, cached) => saveRegistryCache(db, url, cached),
  };
}

export function parseRegistry(body: unknown): AcpRegistryEntry[] {
  const index = acpRegistryIndexSchema.parse(body);
  return index.agents.flatMap((raw) => {
    const entry = acpRegistryEntrySchema.safeParse(raw);
    return entry.success ? [entry.data] : [];
  });
}

async function download(fetchImpl: RegistryFetch, url: string): Promise<unknown> {
  const response = await fetchImpl(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`The ACP registry answered ${response.status}.`);
  return JSON.parse(await boundedText(response));
}

async function boundedText(response: Response): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error('The ACP registry index is too large.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function acpRegistry(deps: RegistryDeps = {}): AcpRegistry {
  const fetchImpl = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const url = deps.url ?? ACP_REGISTRY_URL;
  let cached: { entries: AcpRegistryEntry[]; fetchedAt: Date } | null = null;
  let retryAt = 0;
  let pending: Promise<void> | null = null;
  let restoring: Promise<void> | null = null;

  const restore = async () => {
    try {
      const stored = await deps.cache?.load(url);
      if (stored) cached = { entries: parseRegistry(stored.body), fetchedAt: stored.fetchedAt };
    } catch (error) {
      console.error('Could not read the saved ACP registry index', error);
    }
  };

  const refresh = async () => {
    try {
      const body = await download(fetchImpl, url);
      cached = { entries: parseRegistry(body), fetchedAt: new Date(now()) };
      retryAt = 0;
      await deps.cache?.save(url, { body, fetchedAt: cached.fetchedAt }).catch((error: unknown) => {
        console.error('Could not save the ACP registry index', error);
      });
    } catch {
      retryAt = now() + RETRY_MS;
    } finally {
      pending = null;
    }
  };

  const fresh = () => {
    if (!cached) return false;
    const age = now() - cached.fetchedAt.getTime();
    return age >= 0 && age < REFRESH_MS;
  };

  const snapshot: AcpRegistry['snapshot'] = async ({ retry = false } = {}) => {
    restoring ??= restore();
    await restoring;
    if (!fresh() && (pending || retry || now() >= retryAt)) {
      pending ??= refresh();
      await pending;
    }
    return cached && { ...cached, stale: !fresh() };
  };

  return {
    url,
    snapshot,
    entries: async () => (await snapshot())?.entries ?? null,
  };
}
