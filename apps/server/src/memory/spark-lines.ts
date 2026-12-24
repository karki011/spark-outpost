import {
  MEMORY_LINE_MAX_LENGTH,
  SPARK_MEMORY_MAX_CHARS,
  SPARK_MEMORY_MAX_LINES,
  memoryLineKey,
  memoryLineProblem,
  memoryLineText,
  type EditSparkMemoryOutcome,
  type MemoryLineProblem,
  type SparkMemoryLine,
  type SparkMemorySource,
  type SparkMemoryView,
} from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import { learnedEntries } from './learned/entries.ts';
import { memoryLearningEnabled } from './learned/store.ts';
import { looksSecret } from './line-text.ts';
import { sparkSuggestionCount } from './review/sweep.ts';

interface LineRow {
  id: string;
  body: string;
  source: SparkMemorySource;
  conversation_id: string | null;
  conversation_title: string | null;
  revision: number;
  created_at: Date;
  updated_at: Date;
}

interface StoredLine {
  id: string;
  body: string;
  body_key: string;
  revision: number;
}

export interface NewSparkLine {
  text: string;
  source: SparkMemorySource;
  conversationId: string | null;
  messageId: string | null;
}

export type SparkLineAdd =
  | { outcome: 'added'; lineId: string; revision: number }
  | { outcome: 'duplicate'; lineId: string }
  | { outcome: 'full' | 'secret' }
  | { outcome: 'invalid'; reason: MemoryLineProblem };

export interface SparkLineEdit {
  outcome: EditSparkMemoryOutcome | 'missing';
  reason: MemoryLineProblem | null;
  revision: number | null;
}

export async function lockSparkMemory(
  db: Queryable,
  workspaceId: string,
  sparkId: string,
): Promise<void> {
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
    `spark-memory:${workspaceId}:${sparkId}`,
  ]);
}

async function storedLines(db: Queryable, workspaceId: string, sparkId: string) {
  const { rows } = await db.query<StoredLine>(
    `SELECT id, body, body_key, revision FROM teammate_memory_lines
     WHERE workspace_id = $1 AND teammate_id = $2 ORDER BY position, created_at, id`,
    [workspaceId, sparkId],
  );
  return rows;
}

function usedChars(lines: readonly Pick<StoredLine, 'body'>[]): number {
  return lines.reduce((sum, line) => sum + line.body.length, 0);
}

export async function addSparkLine(
  db: Queryable,
  workspaceId: string,
  sparkId: string,
  line: NewSparkLine,
): Promise<SparkLineAdd> {
  const reason = memoryLineProblem(line.text);
  if (reason) return { outcome: 'invalid', reason };
  const body = memoryLineText(line.text);
  if (looksSecret(line.text) || looksSecret(body)) return { outcome: 'secret' };
  const key = memoryLineKey(body);
  const stored = await storedLines(db, workspaceId, sparkId);
  const same = stored.find((entry) => entry.body_key === key);
  if (same) return { outcome: 'duplicate', lineId: same.id };
  if (stored.length >= SPARK_MEMORY_MAX_LINES) return { outcome: 'full' };
  if (usedChars(stored) + body.length > SPARK_MEMORY_MAX_CHARS) return { outcome: 'full' };
  const lineId = newId();
  await db.query(
    `INSERT INTO teammate_memory_lines
       (id, workspace_id, teammate_id, body, body_key, source, conversation_id, message_id,
        position)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
       (SELECT COALESCE(MAX(position), -1) + 1 FROM teammate_memory_lines
        WHERE teammate_id = $3))`,
    [lineId, workspaceId, sparkId, body, key, line.source, line.conversationId, line.messageId],
  );
  return { outcome: 'added', lineId, revision: 1 };
}

function editRefusal(
  stored: readonly StoredLine[],
  line: StoredLine,
  body: string,
): EditSparkMemoryOutcome | null {
  const key = memoryLineKey(body);
  if (stored.some((entry) => entry.id !== line.id && entry.body_key === key)) return 'duplicate';
  const grown = usedChars(stored) - line.body.length + body.length;
  return grown > SPARK_MEMORY_MAX_CHARS ? 'full' : null;
}

async function rewrite(
  db: Queryable,
  sparkId: string,
  stored: readonly StoredLine[],
  line: StoredLine,
  text: string,
): Promise<SparkLineEdit> {
  const reason = memoryLineProblem(text);
  if (reason) return { outcome: 'invalid', reason, revision: null };
  const body = memoryLineText(text);
  if (looksSecret(text) || looksSecret(body))
    return { outcome: 'secret', reason: null, revision: null };
  if (body === line.body) return { outcome: 'saved', reason: null, revision: line.revision };
  const refused = editRefusal(stored, line, body);
  if (refused) return { outcome: refused, reason: null, revision: null };
  await db.query(
    `UPDATE teammate_memory_lines
     SET body = $3, body_key = $4, revision = revision + 1, updated_at = now()
     WHERE teammate_id = $1 AND id = $2`,
    [sparkId, line.id, body, memoryLineKey(body)],
  );
  return { outcome: 'saved', reason: null, revision: line.revision + 1 };
}

export async function editSparkLine(
  db: Queryable,
  workspaceId: string,
  sparkId: string,
  edit: { lineId: string; text: string; revision: number },
): Promise<SparkLineEdit> {
  await lockSparkMemory(db, workspaceId, sparkId);
  const stored = await storedLines(db, workspaceId, sparkId);
  const line = stored.find((entry) => entry.id === edit.lineId);
  if (!line) return { outcome: 'missing', reason: null, revision: null };
  if (line.revision !== edit.revision) return { outcome: 'conflict', reason: null, revision: null };
  return rewrite(db, sparkId, stored, line, edit.text);
}

export async function replaceSparkLine(
  db: Queryable,
  workspaceId: string,
  sparkId: string,
  replace: { lineId: string; text: string },
): Promise<SparkLineEdit> {
  await lockSparkMemory(db, workspaceId, sparkId);
  const stored = await storedLines(db, workspaceId, sparkId);
  const line = stored.find((entry) => entry.id === replace.lineId);
  if (!line) return { outcome: 'missing', reason: null, revision: null };
  if (memoryLineText(replace.text) === line.body) {
    return { outcome: 'duplicate', reason: null, revision: null };
  }
  return rewrite(db, sparkId, stored, line, replace.text);
}

export async function removeSparkLine(
  db: Queryable,
  workspaceId: string,
  sparkId: string,
  lineId: string,
  revision?: number,
): Promise<{ key: string } | null> {
  await lockSparkMemory(db, workspaceId, sparkId);
  const { rows } = await db.query<{ key: string }>(
    `DELETE FROM teammate_memory_lines
     WHERE workspace_id = $1 AND teammate_id = $2 AND id = $3
       AND ($4::integer IS NULL OR revision = $4)
     RETURNING body_key AS key`,
    [workspaceId, sparkId, lineId, revision ?? null],
  );
  return rows[0] ?? null;
}

export async function sendableSparkLines(
  db: Queryable,
  workspaceId: string,
  sparkId: string,
): Promise<string[]> {
  const stored = await storedLines(db, workspaceId, sparkId);
  return stored.map((line) => line.body).filter((body) => !looksSecret(body));
}

function toLine(row: LineRow): SparkMemoryLine {
  return {
    id: row.id,
    text: row.body,
    source: row.source,
    conversationId: row.conversation_id,
    conversationTitle: row.conversation_title,
    revision: row.revision,
    held: looksSecret(row.body),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function sparkMemoryView(
  db: Queryable,
  workspaceId: string,
  sparkId: string,
  now = new Date(),
): Promise<SparkMemoryView> {
  const { rows } = await db.query<LineRow>(
    `SELECT l.id, l.body, l.source, l.conversation_id, c.title AS conversation_title,
       l.revision, l.created_at, l.updated_at
     FROM teammate_memory_lines l LEFT JOIN conversations c ON c.id = l.conversation_id
     WHERE l.workspace_id = $1 AND l.teammate_id = $2
     ORDER BY l.position, l.created_at, l.id`,
    [workspaceId, sparkId],
  );
  return {
    sparkId,
    lines: rows.map(toLine),
    usedChars: usedChars(rows),
    maxChars: SPARK_MEMORY_MAX_CHARS,
    maxLines: SPARK_MEMORY_MAX_LINES,
    lineMaxLength: MEMORY_LINE_MAX_LENGTH,
    suggestions: await sparkSuggestionCount(db, workspaceId, sparkId, now),
    learning: await memoryLearningEnabled(db, workspaceId),
    learned: await learnedEntries(db, workspaceId, now, sparkId),
  };
}
