import {
  memoryLineKey,
  type CampSection,
  type MemoryCommandResult,
} from '@spark-outpost/contracts';
import { withTransaction, type Db, type Queryable } from '../../persistence/db.ts';
import { lockMemoryReview } from '../../persistence/memory-review.ts';
import { applyMemoryCommandIn, type AppliedCommand } from '../command.ts';
import { suppress } from '../review/suppress.ts';
import { suggestionCutoff } from '../review/sweep.ts';
import { scopeHash, WAITING, type SuggestedScope } from './store.ts';

interface SuggestedRow {
  id: string;
  body: string;
  body_key: string;
  project_id: string | null;
  section: CampSection | null;
  conversation_id: string | null;
}

const ROW = 's.id, s.body, s.body_key, s.project_id, s.section, s.conversation_id';

async function waitingRow(db: Queryable, workspaceId: string, id: string, now: Date) {
  const { rows } = await db.query<SuggestedRow>(
    `SELECT ${ROW} FROM memory_suggestions s WHERE ${WAITING} AND s.id = $3`,
    [workspaceId, suggestionCutoff(now), id],
  );
  return rows[0] ?? null;
}

async function keptBy(db: Queryable, workspaceId: string, id: string, operationId: string) {
  const { rows } = await db.query<SuggestedRow>(
    `SELECT ${ROW} FROM memory_suggestions s
     WHERE s.workspace_id = $1 AND s.id = $2 AND s.origin = 'agent' AND s.status = 'accepted'
       AND s.operation_id = $3`,
    [workspaceId, id, operationId],
  );
  return rows[0] ?? null;
}

function scopeOf(row: SuggestedRow): SuggestedScope {
  return row.project_id ? { kind: 'camp', campId: row.project_id } : { kind: 'about_me' };
}

function commandFor(row: SuggestedRow, operationId: string): AppliedCommand {
  return {
    operationId,
    target: row.project_id
      ? { kind: 'camp', campId: row.project_id, expectedName: null, section: row.section ?? 'know' }
      : { kind: 'about_me' },
    text: row.body,
    origin: { conversationId: null },
  };
}

async function decide(
  db: Queryable,
  row: SuggestedRow,
  status: 'accepted' | 'dismissed',
  now: Date,
  saved: { operationId: string; keyHash: string } | null = null,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE memory_suggestions SET status = $2, decided_at = $3, operation_id = $4,
       saved_key_hash = $5
     WHERE id = $1 AND status = 'open'`,
    [row.id, status, now, saved?.operationId ?? null, saved?.keyHash ?? null],
  );
  return rowCount === 1;
}

async function markSuggestedBy(db: Queryable, lineId: string, row: SuggestedRow): Promise<void> {
  await db.query(
    `UPDATE camp_memory_lines SET source = 'agent',
       conversation_id = (SELECT id FROM conversations WHERE id = $2)
     WHERE id = $1`,
    [lineId, row.conversation_id],
  );
}

export function keepSuggested(
  db: Db,
  workspaceId: string,
  id: string,
  operationId: string,
  now: Date,
): Promise<MemoryCommandResult | null> {
  return withTransaction(db, async (client) => {
    await lockMemoryReview(client, workspaceId);
    const repeated = await keptBy(client, workspaceId, id, operationId);
    if (repeated) {
      return applyMemoryCommandIn(client, workspaceId, commandFor(repeated, operationId));
    }
    const row = await waitingRow(client, workspaceId, id, now);
    if (!row) return null;
    const result = await applyMemoryCommandIn(client, workspaceId, commandFor(row, operationId));
    if (result.outcome !== 'added' && result.outcome !== 'duplicate') return result;
    if (result.outcome === 'added' && row.project_id && result.lineId) {
      await markSuggestedBy(client, result.lineId, row);
    }
    const keyHash = scopeHash(workspaceId, scopeOf(row), memoryLineKey(row.body));
    await decide(client, row, 'accepted', now, { operationId, keyHash });
    return result;
  });
}

export function dismissSuggested(
  db: Db,
  workspaceId: string,
  id: string,
  now: Date,
): Promise<boolean> {
  return withTransaction(db, async (client) => {
    await lockMemoryReview(client, workspaceId);
    const row = await waitingRow(client, workspaceId, id, now);
    if (!row || !(await decide(client, row, 'dismissed', now))) return false;
    const hash = scopeHash(workspaceId, scopeOf(row), row.body_key);
    await suppress(client, workspaceId, null, hash, 'dismissed');
    return true;
  });
}
