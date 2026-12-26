import { createHmac } from 'node:crypto';
import { memoryLineKey, memorySameWordsKey } from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';

export type SuppressReason = 'dismissed' | 'edited' | 'removed' | 'undone';

export function suppressionHash(workspaceId: string, sparkId: string | null, key: string): string {
  return createHmac('sha256', workspaceId)
    .update(`${sparkId ?? 'about-me'}\n${memoryLineKey(key)}`)
    .digest('hex');
}

const UPSERT = `INSERT INTO memory_suppressions (workspace_id, teammate_id, key_hash, reason, until)
  VALUES ($1, $2, $3, $4, $5)`;

export async function suppress(
  db: Queryable,
  workspaceId: string,
  sparkId: string | null,
  hash: string,
  reason: SuppressReason,
): Promise<void> {
  const target = sparkId
    ? '(teammate_id, key_hash) WHERE teammate_id IS NOT NULL'
    : '(workspace_id, key_hash) WHERE teammate_id IS NULL AND project_id IS NULL';
  await db.query(
    `${UPSERT} ON CONFLICT ${target} DO UPDATE SET reason = EXCLUDED.reason, until = NULL`,
    [workspaceId, sparkId, hash, reason, null],
  );
}

export async function suppressForCamp(
  db: Queryable,
  workspaceId: string,
  campId: string,
  hash: string,
  reason: SuppressReason,
): Promise<void> {
  await db.query(
    `INSERT INTO memory_suppressions (workspace_id, project_id, key_hash, reason)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (project_id, key_hash) WHERE project_id IS NOT NULL
     DO UPDATE SET reason = EXCLUDED.reason, until = NULL`,
    [workspaceId, campId, hash, reason],
  );
}

export async function suppressUntil(
  db: Queryable,
  workspaceId: string,
  sparkId: string | null,
  hash: string,
  until: Date,
): Promise<void> {
  const target = sparkId
    ? '(teammate_id, key_hash) WHERE teammate_id IS NOT NULL'
    : '(workspace_id, key_hash) WHERE teammate_id IS NULL AND project_id IS NULL';
  await db.query(
    `${UPSERT} ON CONFLICT ${target} DO UPDATE
       SET until = GREATEST(memory_suppressions.until, EXCLUDED.until)
       WHERE memory_suppressions.reason = 'expired'`,
    [workspaceId, sparkId, hash, 'expired', until],
  );
}

export async function liftSuppression(
  db: Queryable,
  workspaceId: string,
  sparkId: string | null,
  hash: string,
): Promise<void> {
  await db.query(
    `DELETE FROM memory_suppressions
     WHERE workspace_id = $1 AND teammate_id IS NOT DISTINCT FROM $2 AND project_id IS NULL
       AND key_hash = $3`,
    [workspaceId, sparkId, hash],
  );
}

export interface Suppressions {
  blocks(sparkId: string | null, hash: string, evidenceAt: Date): boolean;
}

export async function loadSuppressions(db: Queryable, workspaceId: string): Promise<Suppressions> {
  const { rows } = await db.query<{
    teammate_id: string | null;
    key_hash: string;
    until: Date | null;
  }>(
    `SELECT teammate_id, key_hash, until FROM memory_suppressions
     WHERE workspace_id = $1 AND project_id IS NULL`,
    [workspaceId],
  );
  const held = new Map(
    rows.map((row) => [`${row.teammate_id ?? ''}:${row.key_hash}`, row.until] as const),
  );
  return {
    blocks(sparkId, hash, evidenceAt) {
      const until = held.get(`${sparkId ?? ''}:${hash}`);
      if (until === undefined) return false;
      return until === null || evidenceAt <= until;
    },
  };
}

export async function dismissedSuppressions(db: Queryable, workspaceId: string): Promise<number> {
  const { rows } = await db.query<{ held: number }>(
    `SELECT count(*)::int AS held FROM memory_suppressions
     WHERE workspace_id = $1 AND reason = 'dismissed'`,
    [workspaceId],
  );
  return rows[0]?.held ?? 0;
}

export async function resetSuppressions(db: Queryable, workspaceId: string): Promise<void> {
  await db.query(
    `DELETE FROM memory_suppressions WHERE workspace_id = $1 AND reason = 'dismissed'`,
    [workspaceId],
  );
}

export async function suppressUndoneSuggestion(
  db: Queryable,
  workspaceId: string,
  operationId: string,
): Promise<void> {
  const { rows } = await db.query<{
    teammate_id: string | null;
    project_id: string | null;
    saved_key_hash: string | null;
    origin: 'review' | 'agent';
    body: string;
  }>(
    `SELECT s.teammate_id, o.project_id, s.saved_key_hash, s.origin, s.body
     FROM memory_suggestions s
     LEFT JOIN memory_operations o
       ON o.workspace_id = s.workspace_id AND o.operation_id = s.operation_id
     WHERE s.workspace_id = $1 AND s.operation_id = $2 AND s.status = 'accepted'`,
    [workspaceId, operationId],
  );
  for (const row of rows) {
    if (!row.saved_key_hash) continue;
    if (row.project_id) {
      await suppressForCamp(db, workspaceId, row.project_id, row.saved_key_hash, 'undone');
      continue;
    }
    await suppress(db, workspaceId, row.teammate_id, row.saved_key_hash, 'undone');
    if (row.origin !== 'agent') continue;
    const words = suppressionHash(workspaceId, null, `words:${memorySameWordsKey(row.body)}`);
    await suppress(db, workspaceId, null, words, 'undone');
  }
}
