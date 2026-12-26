import {
  aboutMeHeadingLevel,
  aboutMeUsedChars,
  memoryLineKey as textKey,
  type AboutMeLine,
  type AboutMeSource,
} from '@spark-outpost/contracts';
import { recordAssistantEvent } from '../companion/assistant-events.ts';
import type { Queryable } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import { looksSecret } from '../memory/line-text.ts';
import { retireSavedSuggested, retireSuggestedWords } from '../memory/suggested/store.ts';
import { documentRefusal, fits, hiddenInLine, type DocumentRefusal } from './lines.ts';

export type AddOutcome = 'added' | 'duplicate' | 'full' | 'forgotten' | 'secret' | 'hidden';
export type UpdateOutcome = Exclude<AddOutcome, 'added'> | 'updated' | 'missing';

export interface ChatLine {
  id?: string;
  text: string;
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

interface StoredRow {
  id: string;
  text: string;
}

const IN_ORDER = 'ORDER BY position, created_at, id';

function isHeading(text: string): boolean {
  return aboutMeHeadingLevel(text) > 0;
}

export async function listLines(db: Queryable, workspaceId: string): Promise<AboutMeLine[]> {
  const { rows } = await db.query<LineRow>(
    `SELECT l.id, l.text, l.source, l.conversation_id, c.title AS conversation_title,
       l.created_at, l.updated_at
     FROM about_me_lines l LEFT JOIN conversations c ON c.id = l.conversation_id
     WHERE l.workspace_id = $1 ORDER BY l.position, l.created_at, l.id`,
    [workspaceId],
  );
  return rows.map((row) => ({
    id: row.id,
    text: row.text,
    kind: isHeading(row.text) ? 'heading' : 'line',
    source: row.source,
    conversationId: row.conversation_id,
    conversationTitle: row.conversation_title,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  }));
}

export async function lockAboutMe(db: Queryable, workspaceId: string): Promise<void> {
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`about-me:${workspaceId}`]);
}

export async function sendableTexts(db: Queryable, workspaceId: string): Promise<string[]> {
  const stored = await storedRows(db, workspaceId);
  return stored.map((row) => row.text).filter((text) => !looksSecret(text));
}

async function storedRows(db: Queryable, workspaceId: string): Promise<StoredRow[]> {
  const { rows } = await db.query<StoredRow>(
    `SELECT id, text FROM about_me_lines WHERE workspace_id = $1 ${IN_ORDER}`,
    [workspaceId],
  );
  return rows;
}

async function forgotten(db: Queryable, workspaceId: string, key: string): Promise<boolean> {
  const { rows } = await db.query(
    'SELECT 1 FROM about_me_forgotten WHERE workspace_id = $1 AND text_key = $2',
    [workspaceId, key],
  );
  return rows.length > 0;
}

async function forget(db: Queryable, workspaceId: string, key: string): Promise<void> {
  await db.query(
    `INSERT INTO about_me_forgotten (workspace_id, text_key) VALUES ($1, $2)
     ON CONFLICT (workspace_id, text_key) DO NOTHING`,
    [workspaceId, key],
  );
  await retireSuggestedWords(db, workspaceId, { kind: 'about_me' }, key);
}

async function remember(db: Queryable, workspaceId: string, key: string): Promise<void> {
  await db.query('DELETE FROM about_me_forgotten WHERE workspace_id = $1 AND text_key = $2', [
    workspaceId,
    key,
  ]);
}

export async function addLine(
  db: Queryable,
  workspaceId: string,
  line: ChatLine,
): Promise<AddOutcome> {
  await lockAboutMe(db, workspaceId);
  const key = textKey(line.text);
  if (hiddenInLine(line.text)) return 'hidden';
  if (await forgotten(db, workspaceId, key)) return 'forgotten';
  if (looksSecret(line.text)) return 'secret';
  const texts = (await storedRows(db, workspaceId)).map((row) => row.text);
  if (texts.some((text) => !isHeading(text) && textKey(text) === key)) return 'duplicate';
  if (!fits(aboutMeUsedChars(texts), line.text)) return 'full';
  await db.query(
    `INSERT INTO about_me_lines
       (id, workspace_id, text, source, conversation_id, message_id, position)
     VALUES ($1, $2, $3, 'chat', $4, $5,
       (SELECT COALESCE(MAX(position), -1) + 1 FROM about_me_lines WHERE workspace_id = $2))`,
    [line.id ?? newId(), workspaceId, line.text, line.conversationId, line.messageId],
  );
  await retireSavedSuggested(db, workspaceId);
  return 'added';
}

export async function updateLine(
  db: Queryable,
  workspaceId: string,
  id: string,
  text: string,
): Promise<UpdateOutcome> {
  await lockAboutMe(db, workspaceId);
  const stored = await storedRows(db, workspaceId);
  const line = stored.find((row) => row.id === id && !isHeading(row.text));
  if (!line) return 'missing';
  const key = textKey(text);
  if (hiddenInLine(text)) return 'hidden';
  if (await forgotten(db, workspaceId, key)) return 'forgotten';
  if (looksSecret(text)) return 'secret';
  const others = stored.filter((row) => row.id !== id).map((row) => row.text);
  if (textKey(line.text) === key) return 'duplicate';
  if (others.some((other) => !isHeading(other) && textKey(other) === key)) return 'duplicate';
  if (!fits(aboutMeUsedChars(others), text)) return 'full';
  await db.query(
    'UPDATE about_me_lines SET text = $3, updated_at = now() WHERE workspace_id = $1 AND id = $2',
    [workspaceId, id, text],
  );
  await retireSavedSuggested(db, workspaceId);
  return 'updated';
}

function firstLineByKey(stored: readonly StoredRow[]): Map<string, StoredRow> {
  const byKey = new Map<string, StoredRow>();
  for (const row of stored) {
    const key = textKey(row.text);
    if (!isHeading(row.text) && !byKey.has(key)) byKey.set(key, row);
  }
  return byKey;
}

async function dropRows(
  db: Queryable,
  workspaceId: string,
  stored: readonly StoredRow[],
  kept: ReadonlySet<string>,
  wanted: ReadonlySet<string>,
): Promise<void> {
  const dropped = stored.filter((row) => !kept.has(row.id));
  if (dropped.length === 0) return;
  await db.query('DELETE FROM about_me_lines WHERE workspace_id = $1 AND id = ANY($2::uuid[])', [
    workspaceId,
    dropped.map((row) => row.id),
  ]);
  for (const row of dropped) {
    if (isHeading(row.text) || wanted.has(textKey(row.text))) continue;
    await forget(db, workspaceId, textKey(row.text));
    await recordAssistantEvent(db, workspaceId, 'fact_removed', row.text);
  }
}

async function insertOwnRow(
  db: Queryable,
  workspaceId: string,
  text: string,
  position: number,
): Promise<void> {
  await db.query(
    `INSERT INTO about_me_lines (id, workspace_id, text, source, position)
     VALUES ($1, $2, $3, 'you', $4)`,
    [newId(), workspaceId, text, position],
  );
}

function withLinesLearnedSince(
  typed: readonly string[],
  stored: readonly StoredRow[],
  base: readonly string[] | undefined,
): readonly string[] {
  if (!base) return typed;
  const seen = new Set([...base, ...typed].map(textKey));
  const learned = stored.filter((row) => !isHeading(row.text) && !seen.has(textKey(row.text)));
  return [...typed, ...learned.map((row) => row.text)];
}

export async function replaceLines(
  db: Queryable,
  workspaceId: string,
  typed: readonly string[],
  base?: readonly string[],
): Promise<'saved' | DocumentRefusal> {
  await lockAboutMe(db, workspaceId);
  const stored = await storedRows(db, workspaceId);
  const storedTexts = stored.map((row) => row.text);
  const rows = withLinesLearnedSince(typed, stored, base).map((row) =>
    storedTexts.includes(row) ? row : row.replace(/\t/g, ' '),
  );
  const refused = documentRefusal(rows, storedTexts);
  if (refused) return refused;
  const byKey = firstLineByKey(stored);
  const lines = rows.filter((row) => !isHeading(row));
  const wanted = new Set(lines.map(textKey));
  const kept = new Set(lines.flatMap((row) => byKey.get(textKey(row))?.id ?? []));
  await dropRows(db, workspaceId, stored, kept, wanted);
  for (const [position, text] of rows.entries()) {
    const key = textKey(text);
    const known = isHeading(text) ? undefined : byKey.get(key);
    if (known) {
      await db.query(
        `UPDATE about_me_lines
         SET text = $3, position = $4,
           updated_at = CASE WHEN text = $3 THEN updated_at ELSE now() END
         WHERE workspace_id = $1 AND id = $2`,
        [workspaceId, known.id, text, position],
      );
      continue;
    }
    await insertOwnRow(db, workspaceId, text, position);
    if (!isHeading(text)) await remember(db, workspaceId, key);
  }
  await retireSavedSuggested(db, workspaceId);
  return 'saved';
}

export async function removeLine(
  db: Queryable,
  workspaceId: string,
  id: string,
  options: { forget: boolean; asSaved?: boolean },
): Promise<boolean> {
  await lockAboutMe(db, workspaceId);
  const { rows } = await db.query<{ text: string }>(
    `DELETE FROM about_me_lines
     WHERE workspace_id = $1 AND id = $2 AND ($3::boolean IS NOT TRUE OR updated_at = created_at)
     RETURNING text`,
    [workspaceId, id, options.asSaved === true],
  );
  const removed = rows[0];
  if (!removed) return false;
  if (options.forget) await forget(db, workspaceId, textKey(removed.text));
  await recordAssistantEvent(db, workspaceId, 'fact_removed', removed.text);
  return true;
}
