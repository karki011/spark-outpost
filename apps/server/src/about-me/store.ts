import type { AboutMeLine, AboutMeSource } from '@spark-outpost/contracts';
import { redactText } from '../audit/redact.ts';
import { recordAssistantEvent } from '../companion/assistant-events.ts';
import type { Queryable } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import { fits, textKey, usedChars } from './lines.ts';

export type AddOutcome = 'added' | 'duplicate' | 'full' | 'forgotten' | 'secret';
export type EditOutcome = 'saved' | 'missing' | 'duplicate' | 'full' | 'secret';

export interface NewLine {
  id?: string;
  text: string;
  source: AboutMeSource;
  conversationId: string | null;
  messageId: string | null;
}

interface LineRow {
  id: string;
  text: string;
  source: AboutMeSource;
  conversation_id: string | null;
  conversation_title: string | null;
  created_at: Date;
  updated_at: Date;
}

export async function listLines(db: Queryable, workspaceId: string): Promise<AboutMeLine[]> {
  const { rows } = await db.query<LineRow>(
    `SELECT l.id, l.text, l.source, l.conversation_id, c.title AS conversation_title,
       l.created_at, l.updated_at
     FROM about_me_lines l LEFT JOIN conversations c ON c.id = l.conversation_id
     WHERE l.workspace_id = $1 ORDER BY l.created_at, l.id`,
    [workspaceId],
  );
  return rows.map((row) => ({
    id: row.id,
    text: row.text,
    source: row.source,
    conversationId: row.conversation_id,
    conversationTitle: row.conversation_title,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  }));
}

async function serialized(db: Queryable, workspaceId: string): Promise<void> {
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`about-me:${workspaceId}`]);
}

export async function sendableTexts(db: Queryable, workspaceId: string): Promise<string[]> {
  const texts = await lineTexts(db, workspaceId);
  return texts.filter((text) => redactText(text) === text);
}

async function lineTexts(db: Queryable, workspaceId: string): Promise<string[]> {
  const { rows } = await db.query<{ text: string }>(
    'SELECT text FROM about_me_lines WHERE workspace_id = $1 ORDER BY created_at, id',
    [workspaceId],
  );
  return rows.map((row) => row.text);
}

async function forgotten(db: Queryable, workspaceId: string, key: string): Promise<boolean> {
  const { rows } = await db.query(
    'SELECT 1 FROM about_me_forgotten WHERE workspace_id = $1 AND text_key = $2',
    [workspaceId, key],
  );
  return rows.length > 0;
}

async function remember(db: Queryable, workspaceId: string, key: string): Promise<void> {
  await db.query('DELETE FROM about_me_forgotten WHERE workspace_id = $1 AND text_key = $2', [
    workspaceId,
    key,
  ]);
}

function refusal(others: readonly string[], text: string): 'secret' | 'duplicate' | 'full' | null {
  if (redactText(text) !== text) return 'secret';
  const key = textKey(text);
  if (others.some((other) => textKey(other) === key)) return 'duplicate';
  return fits(usedChars(others), text) ? null : 'full';
}

export async function addLine(
  db: Queryable,
  workspaceId: string,
  line: NewLine,
): Promise<AddOutcome> {
  await serialized(db, workspaceId);
  const key = textKey(line.text);
  if (line.source === 'chat' && (await forgotten(db, workspaceId, key))) return 'forgotten';
  const refused = refusal(await lineTexts(db, workspaceId), line.text);
  if (refused) return refused;
  const { rowCount } = await db.query(
    `INSERT INTO about_me_lines (id, workspace_id, text, source, conversation_id, message_id)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (workspace_id, text) DO NOTHING`,
    [line.id ?? newId(), workspaceId, line.text, line.source, line.conversationId, line.messageId],
  );
  if (rowCount !== 1) return 'duplicate';
  if (line.source === 'you') await remember(db, workspaceId, key);
  return 'added';
}

export async function editLine(
  db: Queryable,
  workspaceId: string,
  id: string,
  text: string,
): Promise<EditOutcome> {
  await serialized(db, workspaceId);
  const { rows } = await db.query<{ id: string; text: string }>(
    'SELECT id, text FROM about_me_lines WHERE workspace_id = $1 ORDER BY created_at, id',
    [workspaceId],
  );
  if (!rows.some((row) => row.id === id)) return 'missing';
  const others = rows.filter((row) => row.id !== id).map((row) => row.text);
  const refused = refusal(others, text);
  if (refused) return refused;
  await db.query(
    `UPDATE about_me_lines SET text = $3, source = 'you', updated_at = now()
     WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, id, text],
  );
  await remember(db, workspaceId, textKey(text));
  return 'saved';
}

export async function removeLine(
  db: Queryable,
  workspaceId: string,
  id: string,
  options: { forget: boolean },
): Promise<boolean> {
  const { rows } = await db.query<{ text: string }>(
    'DELETE FROM about_me_lines WHERE workspace_id = $1 AND id = $2 RETURNING text',
    [workspaceId, id],
  );
  const removed = rows[0];
  if (!removed) return false;
  if (options.forget) {
    await db.query(
      `INSERT INTO about_me_forgotten (workspace_id, text_key) VALUES ($1, $2)
       ON CONFLICT (workspace_id, text_key) DO NOTHING`,
      [workspaceId, textKey(removed.text)],
    );
  }
  await recordAssistantEvent(db, workspaceId, 'fact_removed', removed.text);
  return true;
}
