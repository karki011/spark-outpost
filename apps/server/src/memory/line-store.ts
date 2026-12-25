import {
  SPARK_MEMORY_MAX_CHARS,
  SPARK_MEMORY_MAX_LINES,
  memoryLineKey,
  memoryLineProblem,
  memoryLineText,
  type EditSparkMemoryOutcome,
  type MemoryLineProblem,
} from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import { looksSecret } from './line-text.ts';

export interface LineOwner {
  workspaceId: string;
  kind: 'spark' | 'camp';
  id: string;
}

const TABLES = {
  spark: { table: 'teammate_memory_lines', owner: 'teammate_id' },
  camp: { table: 'camp_memory_lines', owner: 'project_id' },
} as const;

export interface StoredLine {
  id: string;
  body: string;
  body_key: string;
  revision: number;
}

export interface NewLine {
  text: string;
  source: 'chat' | 'user' | 'project';
  conversationId: string | null;
  messageId: string | null;
}

export type LineAdd =
  | { outcome: 'added'; lineId: string; revision: number }
  | { outcome: 'duplicate'; lineId: string }
  | { outcome: 'full' | 'secret' }
  | { outcome: 'invalid'; reason: MemoryLineProblem };

export interface LineEdit {
  outcome: EditSparkMemoryOutcome | 'missing';
  reason: MemoryLineProblem | null;
  revision: number | null;
}

export async function lockLines(db: Queryable, owner: LineOwner): Promise<void> {
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
    `${owner.kind}-memory:${owner.workspaceId}:${owner.id}`,
  ]);
}

export async function storedLines(db: Queryable, line: LineOwner): Promise<StoredLine[]> {
  const { table, owner } = TABLES[line.kind];
  const { rows } = await db.query<StoredLine>(
    `SELECT id, body, body_key, revision FROM ${table}
     WHERE workspace_id = $1 AND ${owner} = $2 ORDER BY position, created_at, id`,
    [line.workspaceId, line.id],
  );
  return rows;
}

export function usedChars(lines: readonly Pick<StoredLine, 'body'>[]): number {
  return lines.reduce((sum, line) => sum + line.body.length, 0);
}

export async function addLineTo(db: Queryable, to: LineOwner, line: NewLine): Promise<LineAdd> {
  const reason = memoryLineProblem(line.text);
  if (reason) return { outcome: 'invalid', reason };
  const body = memoryLineText(line.text);
  if (looksSecret(line.text) || looksSecret(body)) return { outcome: 'secret' };
  const key = memoryLineKey(body);
  const stored = await storedLines(db, to);
  const same = stored.find((entry) => entry.body_key === key);
  if (same) return { outcome: 'duplicate', lineId: same.id };
  if (stored.length >= SPARK_MEMORY_MAX_LINES) return { outcome: 'full' };
  if (usedChars(stored) + body.length > SPARK_MEMORY_MAX_CHARS) return { outcome: 'full' };
  const lineId = newId();
  const { table, owner } = TABLES[to.kind];
  await db.query(
    `INSERT INTO ${table}
       (id, workspace_id, ${owner}, body, body_key, source, conversation_id, message_id, position)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
       (SELECT COALESCE(MAX(position), -1) + 1 FROM ${table} WHERE ${owner} = $3))`,
    [lineId, to.workspaceId, to.id, body, key, line.source, line.conversationId, line.messageId],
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
  of: LineOwner,
  stored: readonly StoredLine[],
  line: StoredLine,
  text: string,
): Promise<LineEdit> {
  const reason = memoryLineProblem(text);
  if (reason) return { outcome: 'invalid', reason, revision: null };
  const body = memoryLineText(text);
  if (looksSecret(text) || looksSecret(body))
    return { outcome: 'secret', reason: null, revision: null };
  if (body === line.body) return { outcome: 'saved', reason: null, revision: line.revision };
  const refused = editRefusal(stored, line, body);
  if (refused) return { outcome: refused, reason: null, revision: null };
  const { table, owner } = TABLES[of.kind];
  await db.query(
    `UPDATE ${table}
     SET body = $3, body_key = $4, revision = revision + 1, updated_at = now()
     WHERE ${owner} = $1 AND id = $2`,
    [of.id, line.id, body, memoryLineKey(body)],
  );
  return { outcome: 'saved', reason: null, revision: line.revision + 1 };
}

export async function editLineOf(
  db: Queryable,
  of: LineOwner,
  edit: { lineId: string; text: string; revision: number },
): Promise<LineEdit> {
  await lockLines(db, of);
  const stored = await storedLines(db, of);
  const line = stored.find((entry) => entry.id === edit.lineId);
  if (!line) return { outcome: 'missing', reason: null, revision: null };
  if (line.revision !== edit.revision) return { outcome: 'conflict', reason: null, revision: null };
  return rewrite(db, of, stored, line, edit.text);
}

export async function replaceLineOf(
  db: Queryable,
  of: LineOwner,
  replace: { lineId: string; text: string },
): Promise<LineEdit> {
  await lockLines(db, of);
  const stored = await storedLines(db, of);
  const line = stored.find((entry) => entry.id === replace.lineId);
  if (!line) return { outcome: 'missing', reason: null, revision: null };
  if (memoryLineText(replace.text) === line.body) {
    return { outcome: 'duplicate', reason: null, revision: null };
  }
  return rewrite(db, of, stored, line, replace.text);
}

export async function removeLineOf(
  db: Queryable,
  of: LineOwner,
  lineId: string,
  revision?: number,
): Promise<{ key: string } | null> {
  await lockLines(db, of);
  const { table, owner } = TABLES[of.kind];
  const { rows } = await db.query<{ key: string }>(
    `DELETE FROM ${table}
     WHERE workspace_id = $1 AND ${owner} = $2 AND id = $3
       AND ($4::integer IS NULL OR revision = $4)
     RETURNING body_key AS key`,
    [of.workspaceId, of.id, lineId, revision ?? null],
  );
  return rows[0] ?? null;
}
