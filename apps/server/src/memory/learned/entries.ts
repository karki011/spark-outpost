import {
  MEMORY_LEARNED_PAUSE_DAYS,
  MEMORY_PREVIEW_QUOTE_MAX_LENGTH,
  MEMORY_UNDO_DAYS,
  memoryLearnedText,
  memoryLineKey,
  type MemoryLearnedEntry,
  type MemoryLearnedPause,
} from '@spark-outpost/contracts';
import { redactText } from '../../audit/redact.ts';
import { ellipsize, oneLine } from '../../digest/text.ts';
import { withTransaction, type Db, type Queryable } from '../../persistence/db.ts';
import { lockMemoryReview } from '../../persistence/memory-review.ts';
import { suppress, suppressionHash, type SuppressReason } from '../review/suppress.ts';

const DAY_MS = 24 * 3_600_000;

export function staleBefore(now: Date): Date {
  return new Date(now.getTime() - MEMORY_LEARNED_PAUSE_DAYS * DAY_MS);
}

interface EvidenceRow {
  conversationId: string;
  title: string;
  messageId: string;
  text: string;
  at: string;
}

interface EntryRow {
  id: string;
  teammate_id: string | null;
  teammate_name: string | null;
  category: string;
  value: string;
  pause_reason: MemoryLearnedPause | null;
  stale: boolean;
  saved_at: Date;
  operation_id: string | null;
  undone: boolean;
  evidence: EvidenceRow[] | null;
}

function undoUntil(row: EntryRow, now: Date): string | null {
  if (!row.operation_id || row.undone) return null;
  const until = new Date(row.saved_at.getTime() + MEMORY_UNDO_DAYS * DAY_MS);
  return until > now ? until.toISOString() : null;
}

export async function learnedEntries(
  db: Queryable,
  workspaceId: string,
  now: Date,
  sparkId?: string,
): Promise<MemoryLearnedEntry[]> {
  const { rows } = await db.query<EntryRow>(
    `SELECT l.id, l.teammate_id, t.name AS teammate_name, l.category, l.value, l.pause_reason,
       l.last_supported_at <= $3 AS stale, l.saved_at, l.operation_id, COALESCE(o.undone_at IS NOT NULL, true) AS undone,
       (SELECT jsonb_agg(jsonb_build_object(
           'conversationId', c.id, 'title', c.title, 'messageId', m.id, 'text', m.content,
           'at', m.created_at) ORDER BY m.created_at DESC)
        FROM memory_learned_evidence e
        JOIN messages m ON m.id = e.message_id
        JOIN conversations c ON c.id = m.conversation_id
        WHERE e.learned_id = l.id) AS evidence
     FROM memory_learned l
     LEFT JOIN teammates t ON t.id = l.teammate_id
     LEFT JOIN memory_operations o
       ON o.workspace_id = l.workspace_id AND o.operation_id = l.operation_id
     WHERE l.workspace_id = $1 AND l.status <> 'candidate'
       AND ($2::uuid IS NULL OR l.teammate_id = $2)
     ORDER BY l.teammate_id NULLS FIRST, l.saved_at, l.id`,
    [workspaceId, sparkId ?? null, staleBefore(now)],
  );
  return rows.flatMap((row) => {
    const text = memoryLearnedText(row.category, row.value);
    if (text === null) return [];
    return [
      {
        id: row.id,
        target:
          row.teammate_id && row.teammate_name
            ? { kind: 'spark' as const, sparkId: row.teammate_id, name: row.teammate_name }
            : { kind: 'about_me' as const },
        text,
        paused: row.pause_reason ?? (row.stale ? 'stale' : null),
        learnedAt: row.saved_at.toISOString(),
        operationId: row.operation_id,
        undoUntil: undoUntil(row, now),
        evidence: (row.evidence ?? []).map((evidence) => ({
          conversationId: evidence.conversationId,
          title: evidence.title,
          messageId: evidence.messageId,
          quote: ellipsize(oneLine(redactText(evidence.text)), MEMORY_PREVIEW_QUOTE_MAX_LENGTH),
          at: new Date(evidence.at).toISOString(),
        })),
      },
    ];
  });
}

export interface StoredLearned {
  id: string;
  teammate_id: string | null;
  text: string;
}

export async function storedEntries(
  db: Queryable,
  workspaceId: string,
  where: string,
  values: readonly unknown[],
): Promise<StoredLearned[]> {
  const { rows } = await db.query<{
    id: string;
    teammate_id: string | null;
    category: string;
    value: string;
  }>(
    `SELECT id, teammate_id, category, value FROM memory_learned
     WHERE workspace_id = $1 AND status <> 'candidate' AND ${where} FOR UPDATE`,
    [workspaceId, ...values],
  );
  return rows.flatMap((row) => {
    const text = memoryLearnedText(row.category, row.value);
    return text === null ? [] : [{ id: row.id, teammate_id: row.teammate_id, text }];
  });
}

async function forget(
  db: Queryable,
  workspaceId: string,
  entry: StoredLearned,
  reason: SuppressReason,
): Promise<void> {
  await db.query('DELETE FROM memory_learned WHERE id = $1', [entry.id]);
  const hash = suppressionHash(workspaceId, entry.teammate_id, memoryLineKey(entry.text));
  await suppress(db, workspaceId, entry.teammate_id, hash, reason);
}

export async function learnedOperation(
  db: Queryable,
  workspaceId: string,
  operationId: string,
): Promise<boolean> {
  const { rows } = await db.query(
    'SELECT 1 FROM memory_learned WHERE workspace_id = $1 AND operation_id = $2',
    [workspaceId, operationId],
  );
  return rows.length > 0;
}

export async function undoLearned(
  db: Queryable,
  workspaceId: string,
  operationId: string,
): Promise<boolean> {
  const [entry] = await storedEntries(db, workspaceId, 'operation_id = $2', [operationId]);
  if (!entry) return false;
  await forget(db, workspaceId, entry, 'undone');
  return true;
}

export function removeLearned(db: Db, workspaceId: string, id: string): Promise<boolean> {
  return withTransaction(db, async (client) => {
    await lockMemoryReview(client, workspaceId);
    const [entry] = await storedEntries(client, workspaceId, 'id = $2', [id]);
    if (!entry) return false;
    await forget(client, workspaceId, entry, 'removed');
    return true;
  });
}

export function removeAllLearned(db: Db, workspaceId: string): Promise<number> {
  return withTransaction(db, async (client) => {
    await lockMemoryReview(client, workspaceId);
    const entries = await storedEntries(client, workspaceId, 'true', []);
    for (const entry of entries) await forget(client, workspaceId, entry, 'removed');
    await client.query('DELETE FROM memory_learned WHERE workspace_id = $1', [workspaceId]);
    return entries.length;
  });
}
