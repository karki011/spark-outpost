import { createHmac } from 'node:crypto';
import {
  memoryLearnedText,
  memoryLineKey,
  type MemoryLearnedCategory,
  type MemoryLearnedPause,
} from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';
import { localDay } from '../../recap/week.ts';
import type { Pointer } from './window.ts';

export type LearnedStatus = 'candidate' | 'active' | 'paused';

export interface LearnedRow {
  id: string;
  sparkId: string | null;
  category: MemoryLearnedCategory;
  value: string;
  text: string;
  status: LearnedStatus;
  pauseReason: MemoryLearnedPause | null;
  pausedAt: Date | null;
  lastSupportedAt: Date | null;
  pointers: Pointer[];
}

export async function memoryLearningEnabled(db: Queryable, workspaceId: string): Promise<boolean> {
  const { rows } = await db.query<{ enabled: boolean }>(
    `SELECT memory_history AND memory_suggestions AND memory_learning AS enabled
     FROM profiles WHERE workspace_id = $1`,
    [workspaceId],
  );
  return rows[0]?.enabled === true;
}

export function requestHash(workspaceId: string, typed: string): string {
  return createHmac('sha256', workspaceId).update(memoryLineKey(typed)).digest('hex');
}

interface StoredRow {
  id: string;
  teammate_id: string | null;
  category: string;
  value: string;
  status: LearnedStatus;
  pause_reason: MemoryLearnedPause | null;
  paused_at: Date | null;
  last_supported_at: Date | null;
  pointers: { messageId: string; projectId: string | null; typedAt: string; textHash: string }[];
}

export async function learnedRows(db: Queryable, workspaceId: string): Promise<LearnedRow[]> {
  const { rows } = await db.query<StoredRow>(
    `SELECT l.id, l.teammate_id, l.category, l.value, l.status, l.pause_reason, l.paused_at,
       l.last_supported_at,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('messageId', e.message_id,
           'projectId', e.project_id, 'typedAt', e.typed_at, 'textHash', e.text_hash)
           ORDER BY e.typed_at, e.message_id)
         FROM memory_learned_evidence e WHERE e.learned_id = l.id), '[]'::jsonb) AS pointers
     FROM memory_learned l WHERE l.workspace_id = $1 ORDER BY l.created_at, l.id`,
    [workspaceId],
  );
  return rows.flatMap((row) => {
    const text = memoryLearnedText(row.category, row.value);
    if (text === null) return [];
    return [
      {
        id: row.id,
        sparkId: row.teammate_id,
        category: row.category as MemoryLearnedCategory,
        value: row.value,
        text,
        status: row.status,
        pauseReason: row.pause_reason,
        pausedAt: row.paused_at,
        lastSupportedAt: row.last_supported_at,
        pointers: row.pointers.map((pointer) => {
          const typedAt = new Date(pointer.typedAt);
          return { ...pointer, typedAt, typedDay: localDay(typedAt) };
        }),
      },
    ];
  });
}

export async function insertPointer(db: Queryable, learnedId: string, pointer: Pointer) {
  await db.query(
    `INSERT INTO memory_learned_evidence (learned_id, message_id, project_id, typed_at, typed_day,
       text_hash)
     VALUES ($1, $2, $3, $4, $5::date, $6) ON CONFLICT DO NOTHING`,
    [
      learnedId,
      pointer.messageId,
      pointer.projectId,
      pointer.typedAt,
      pointer.typedDay,
      pointer.textHash,
    ],
  );
  await db.query(
    `UPDATE memory_learned SET last_supported_at = GREATEST(last_supported_at, $2::timestamptz)
     WHERE id = $1 AND last_supported_at IS DISTINCT FROM GREATEST(last_supported_at, $2::timestamptz)`,
    [learnedId, pointer.typedAt],
  );
}

export async function deletePointer(db: Queryable, learnedId: string, messageId: string) {
  await db.query('DELETE FROM memory_learned_evidence WHERE learned_id = $1 AND message_id = $2', [
    learnedId,
    messageId,
  ]);
}

export async function pauseLearned(
  db: Queryable,
  row: LearnedRow,
  reason: MemoryLearnedPause,
  now: Date,
): Promise<void> {
  await db.query(
    `UPDATE memory_learned SET status = 'paused', pause_reason = $2, paused_at = $3
     WHERE id = $1 AND status = 'active'`,
    [row.id, reason, now],
  );
  row.status = 'paused';
  row.pauseReason = reason;
  row.pausedAt = now;
}

export async function resumeLearned(db: Queryable, row: LearnedRow): Promise<void> {
  await db.query(
    `UPDATE memory_learned SET status = 'active', pause_reason = NULL, paused_at = NULL
     WHERE id = $1 AND status = 'paused'`,
    [row.id],
  );
  row.status = 'active';
  row.pauseReason = null;
  row.pausedAt = null;
}
