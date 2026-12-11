import {
  acpRegistryEntrySchema,
  acpRegistryIndexSchema,
  type AcpRegistryEntry,
} from '@spark-outpost/contracts';

export const ACP_REGISTRY_URL =
  'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json';

const REFRESH_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_BYTES = 4 * 1024 * 1024;

export type RegistryFetch = (url: string, init: RequestInit) => Promise<Response>;

export interface RegistryDeps {
  fetch?: RegistryFetch;
  now?: () => number;
  url?: string;
}

export interface AcpRegistry {
  entries(): Promise<readonly AcpRegistryEntry[] | null>;
}

export function parseRegistry(body: unknown): AcpRegistryEntry[] {
  const index = acpRegistryIndexSchema.parse(body);
  return index.agents.flatMap((raw) => {
    const entry = acpRegistryEntrySchema.safeParse(raw);
    return entry.success ? [entry.data] : [];
  });
}

async function download(fetchImpl: RegistryFetch, url: string): Promise<AcpRegistryEntry[]> {
  const response = await fetchImpl(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`The ACP registry answered ${response.status}.`);
  return parseRegistry(JSON.parse(await boundedText(response)));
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
  let cached: { entries: AcpRegistryEntry[]; at: number } | null = null;
  let retryAt = 0;
  let pending: Promise<AcpRegistryEntry[] | null> | null = null;

  const refresh = async () => {
    try {
      const entries = await download(fetchImpl, url);
      cached = { entries, at: now() };
      return entries;
    } catch {
      retryAt = now() + RETRY_MS;
      return cached?.entries ?? null;
    } finally {
      pending = null;
    }
  };

  return {
    entries() {
      const fresh = cached !== null && now() - cached.at < REFRESH_MS;
      if (fresh || now() < retryAt) return Promise.resolve(cached?.entries ?? null);
      pending ??= refresh();
      return pending;
    },
  };
}
