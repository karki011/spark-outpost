import type { ArtifactShare } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';

interface ShareRow {
  share_id: string;
  url: string;
  expires_at: Date;
  has_passcode: boolean;
  created_at: Date;
}

export interface StoredShare {
  shareId: string;
  url: string;
  expiresAt: string;
  hasPasscode: boolean;
  createdAt: string;
}

export interface ShareKey {
  table: 'artifact_page_shares' | 'meeting_shares';
  columns: readonly string[];
  values: readonly unknown[];
}

export interface PendingShare {
  shareId: string;
  url: string;
  expiresAt: Date;
  hasPasscode: boolean;
}

export interface HeldShare {
  shareId: string;
  live: boolean;
  stale: boolean;
}

const TABLES = ['artifact_page_shares', 'meeting_shares'] as const;
const COLUMNS = 'share_id, url, expires_at, has_passcode, created_at';
const PENDING_STALE_AFTER = "interval '1 minute'";

export function artifactShareKey(artifactId: string, version: number): ShareKey {
  return {
    table: 'artifact_page_shares',
    columns: ['artifact_id', 'version'],
    values: [artifactId, version],
  };
}

export function meetingShareKey(meetingId: string): ShareKey {
  return { table: 'meeting_shares', columns: ['meeting_id'], values: [meetingId] };
}

function matches(key: ShareKey): string {
  return key.columns.map((column, index) => `${column} = $${index + 1}`).join(' AND ');
}

function toShare(row: ShareRow): StoredShare {
  return {
    shareId: row.share_id,
    url: row.url,
    expiresAt: row.expires_at.toISOString(),
    hasPasscode: row.has_passcode,
    createdAt: row.created_at.toISOString(),
  };
}

export async function liveShareAt(db: Queryable, key: ShareKey): Promise<StoredShare | null> {
  const { rows } = await db.query<ShareRow>(
    `SELECT ${COLUMNS} FROM ${key.table}
     WHERE ${matches(key)} AND state = 'live' AND expires_at > now()`,
    [...key.values],
  );
  return rows[0] ? toShare(rows[0]) : null;
}

export async function liveShare(
  db: Queryable,
  artifactId: string,
  version: number,
): Promise<ArtifactShare | null> {
  const share = await liveShareAt(db, artifactShareKey(artifactId, version));
  return share ? { ...share, version } : null;
}

export async function heldShare(db: Queryable, key: ShareKey): Promise<HeldShare | null> {
  const { rows } = await db.query<{ share_id: string; live: boolean; stale: boolean }>(
    `SELECT share_id, state = 'live' AS live,
            created_at < now() - ${PENDING_STALE_AFTER} AS stale
     FROM ${key.table} WHERE ${matches(key)}`,
    [...key.values],
  );
  const row = rows[0];
  return row ? { shareId: row.share_id, live: row.live, stale: row.stale } : null;
}

export async function removeExpiredShare(db: Queryable, key: ShareKey): Promise<string | null> {
  const { rows } = await db.query<{ share_id: string }>(
    `DELETE FROM ${key.table} WHERE ${matches(key)} AND expires_at <= now()
     RETURNING share_id`,
    [...key.values],
  );
  return rows[0]?.share_id ?? null;
}

export async function insertPendingShare(
  db: Queryable,
  key: ShareKey,
  share: PendingShare,
): Promise<boolean> {
  const columns = ['share_id', ...key.columns, 'state', 'url', 'expires_at', 'has_passcode'];
  const values = [share.shareId, ...key.values, 'pending', share.url, share.expiresAt];
  const params = [...values, share.hasPasscode];
  const placeholders = params.map((_, index) => `$${index + 1}`).join(', ');
  const { rowCount } = await db.query(
    `INSERT INTO ${key.table} (${columns.join(', ')}) VALUES (${placeholders})
     ON CONFLICT DO NOTHING`,
    params,
  );
  return rowCount === 1;
}

export async function markShareLive(
  db: Queryable,
  key: ShareKey,
  shareId: string,
  expiresAt: Date,
): Promise<StoredShare | null> {
  const { rows } = await db.query<ShareRow>(
    `UPDATE ${key.table} SET state = 'live', expires_at = $2
     WHERE share_id = $1 AND state = 'pending'
     RETURNING ${COLUMNS}`,
    [shareId, expiresAt],
  );
  return rows[0] ? toShare(rows[0]) : null;
}

export async function lockPendingShare(client: Queryable, shareId: string): Promise<string | null> {
  for (const table of TABLES) {
    const { rows } = await client.query<{ url: string }>(
      `SELECT url FROM ${table} WHERE share_id = $1 AND state = 'pending' FOR UPDATE`,
      [shareId],
    );
    if (rows[0]) return rows[0].url;
  }
  return null;
}

export async function deleteShare(db: Queryable, shareId: string): Promise<void> {
  await db.query(
    `WITH artifact AS (DELETE FROM artifact_page_shares WHERE share_id = $1)
     DELETE FROM meeting_shares WHERE share_id = $1`,
    [shareId],
  );
}

export async function expiredShareIds(db: Queryable): Promise<string[]> {
  const { rows } = await db.query<{ share_id: string }>(
    `SELECT share_id, created_at FROM artifact_page_shares WHERE expires_at <= now()
     UNION ALL
     SELECT share_id, created_at FROM meeting_shares WHERE expires_at <= now()
     ORDER BY created_at`,
  );
  return rows.map((row) => row.share_id);
}

export async function orphanShares(db: Queryable): Promise<{ shareId: string; url: string }[]> {
  const { rows } = await db.query<{ share_id: string; url: string }>(
    `SELECT s.share_id, s.url, s.created_at FROM artifact_page_shares s
     WHERE s.state = 'live' AND NOT EXISTS (
       SELECT 1 FROM artifact_page_versions v
       WHERE v.artifact_id = s.artifact_id AND v.version = s.version
     ) AND s.expires_at > now()
     UNION ALL
     SELECT s.share_id, s.url, s.created_at FROM meeting_shares s
     WHERE s.state = 'live' AND NOT EXISTS (SELECT 1 FROM meetings m WHERE m.id = s.meeting_id)
       AND s.expires_at > now()
     ORDER BY created_at`,
  );
  return rows.map((row) => ({ shareId: row.share_id, url: row.url }));
}

export async function stalePendingShareIds(db: Queryable): Promise<string[]> {
  const stale = `state = 'pending' AND created_at < now() - ${PENDING_STALE_AFTER}
       AND expires_at > now()`;
  const { rows } = await db.query<{ share_id: string }>(
    `SELECT share_id, created_at FROM artifact_page_shares WHERE ${stale}
     UNION ALL
     SELECT share_id, created_at FROM meeting_shares WHERE ${stale}
     ORDER BY created_at`,
  );
  return rows.map((row) => row.share_id);
}
