import type { MemoryCommandResult } from '@spark-outpost/contracts';
import { withTransaction, type Db, type Queryable } from '../../persistence/db.ts';
import { lockMemoryReview } from '../../persistence/memory-review.ts';
import { applyMemoryCommandIn, type AppliedCommand } from '../command.ts';
import { lockAboutMe } from '../../about-me/store.ts';
import { campLines } from '../camp/lines.ts';
import { lockLines } from '../line-store.ts';
import { lockOperation } from '../receipts.ts';
import {
  savedHash,
  scopeOf,
  standingOf,
  suppressIn,
  waitingSuggested,
  type WaitingRow,
} from './store.ts';

type SuggestedRow = Pick<
  WaitingRow,
  'id' | 'body' | 'body_key' | 'project_id' | 'section' | 'conversation_id'
>;

export interface Decision {
  id: string;
  campId: string | null;
}

async function waitingRow(db: Queryable, workspaceId: string, seen: Decision, now: Date) {
  const rows = await waitingSuggested(db, workspaceId, now);
  return rows.find((row) => row.id === seen.id && row.project_id === seen.campId) ?? null;
}

async function lockScope(db: Queryable, workspaceId: string, row: SuggestedRow): Promise<void> {
  if (row.project_id) await lockLines(db, campLines(workspaceId, row.project_id));
  else await lockAboutMe(db, workspaceId);
}

async function withdrawn(db: Queryable, row: SuggestedRow, now: Date): Promise<null> {
  await db.query(
    `UPDATE memory_suggestions SET status = 'withdrawn', decided_at = $2, operation_id = NULL,
       saved_key_hash = NULL
     WHERE id = $1`,
    [row.id, now],
  );
  return null;
}

async function keptBy(db: Queryable, workspaceId: string, id: string, operationId: string) {
  const { rows } = await db.query<SuggestedRow>(
    `SELECT s.id, s.body, s.body_key, s.project_id, s.section, s.conversation_id
     FROM memory_suggestions s
     WHERE s.workspace_id = $1 AND s.id = $2 AND s.origin = 'agent' AND s.status = 'accepted'
       AND s.operation_id = $3`,
    [workspaceId, id, operationId],
  );
  return rows[0] ?? null;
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
     WHERE id = $1 AND status = 'open' AND project_id IS NOT DISTINCT FROM $6`,
    [row.id, status, now, saved?.operationId ?? null, saved?.keyHash ?? null, row.project_id],
  );
  return rowCount === 1;
}

async function reopen(db: Queryable, row: SuggestedRow): Promise<void> {
  await db.query(
    `UPDATE memory_suggestions SET status = 'open', decided_at = NULL, operation_id = NULL,
       saved_key_hash = NULL
     WHERE id = $1`,
    [row.id],
  );
}

async function markSuggestedBy(db: Queryable, lineId: string, row: SuggestedRow): Promise<void> {
  const table = row.project_id ? 'camp_memory_lines' : 'about_me_lines';
  await db.query(
    `UPDATE ${table} SET source = 'agent',
       conversation_id = (SELECT id FROM conversations WHERE id = $2)
     WHERE id = $1`,
    [lineId, row.conversation_id],
  );
}

export function keepSuggested(
  db: Db,
  workspaceId: string,
  seen: Decision,
  operationId: string,
  now: Date,
): Promise<MemoryCommandResult | null> {
  return withTransaction(db, async (client) => {
    await lockMemoryReview(client, workspaceId);
    const repeated = await keptBy(client, workspaceId, seen.id, operationId);
    if (repeated) {
      return applyMemoryCommandIn(client, workspaceId, commandFor(repeated, operationId));
    }
    const row = await waitingRow(client, workspaceId, seen, now);
    if (!row) return null;
    const keyHash = savedHash(workspaceId, scopeOf(row), row.body);
    if (!(await decide(client, row, 'accepted', now, { operationId, keyHash }))) return null;
    await lockOperation(client, workspaceId, operationId);
    await lockScope(client, workspaceId, row);
    const standing = await standingOf(client, workspaceId, scopeOf(row), row.body, now);
    if (standing.declined || standing.saved) return withdrawn(client, row, now);
    const result = await applyMemoryCommandIn(client, workspaceId, commandFor(row, operationId));
    if (result.outcome !== 'added' && result.outcome !== 'duplicate') {
      await reopen(client, row);
      return result;
    }
    if (result.outcome === 'added' && result.lineId) {
      await markSuggestedBy(client, result.lineId, row);
    }
    return result;
  });
}

export function dismissSuggested(
  db: Db,
  workspaceId: string,
  seen: Decision,
  now: Date,
): Promise<boolean> {
  return withTransaction(db, async (client) => {
    await lockMemoryReview(client, workspaceId);
    const row = await waitingRow(client, workspaceId, seen, now);
    if (!row || !(await decide(client, row, 'dismissed', now))) return false;
    await suppressIn(client, workspaceId, scopeOf(row), row.body, 'dismissed');
    return true;
  });
}
