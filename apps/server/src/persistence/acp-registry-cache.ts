import type { Queryable } from './db.ts';

export interface CachedRegistry {
  body: unknown;
  fetchedAt: Date;
}

export async function loadRegistryCache(
  db: Queryable,
  url: string,
): Promise<CachedRegistry | null> {
  const { rows } = await db.query<{ body: unknown; fetched_at: Date }>(
    'SELECT body, fetched_at FROM acp_registry_cache WHERE url = $1',
    [url],
  );
  return rows[0] ? { body: rows[0].body, fetchedAt: rows[0].fetched_at } : null;
}

export async function saveRegistryCache(
  db: Queryable,
  url: string,
  { body, fetchedAt }: CachedRegistry,
): Promise<void> {
  await db.query(
    `INSERT INTO acp_registry_cache (url, body, fetched_at) VALUES ($1, $2, $3)
     ON CONFLICT (url) DO UPDATE SET body = $2, fetched_at = $3`,
    [url, JSON.stringify(body), fetchedAt],
  );
}
