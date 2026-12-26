import {
  ABOUT_ME_MAX_CHARS,
  SPARK_MEMORY_MAX_CHARS,
  aboutMeHeadingLevel,
  aboutMeUsedChars,
  memoryLineKey,
} from '@spark-outpost/contracts';
import { lockAboutMe } from '../../about-me/store.ts';
import type { Queryable } from '../../persistence/db.ts';
import type { ReceiptRow } from '../receipts.ts';
import { lockLines } from '../line-store.ts';
import { sparkLines } from '../spark-lines.ts';
import { retireSavedSuggested } from '../suggested/store.ts';
import { suppressionHash } from './suppress.ts';
import { lineToReplace, type SavedLine } from './wording.ts';

export class StaleSuggestionError extends Error {
  constructor() {
    super('Your memory changed since this suggestion was shown. Look at it again.');
  }
}

export async function savedLinesByScope(
  db: Queryable,
  workspaceId: string,
): Promise<Map<string, SavedLine[]>> {
  const { rows } = await db.query<{ scope: string; id: string; text: string }>(
    `SELECT scope, id, text FROM (
       SELECT '' AS scope, id, text, position, created_at FROM about_me_lines
       WHERE workspace_id = $1
       UNION ALL
       SELECT teammate_id::text, id, body, position, created_at FROM teammate_memory_lines
       WHERE workspace_id = $1
     ) lines ORDER BY scope, position, created_at, id`,
    [workspaceId],
  );
  const byScope = new Map<string, SavedLine[]>();
  for (const row of rows) {
    if (aboutMeHeadingLevel(row.text) > 0) continue;
    const line = { id: row.id, text: row.text };
    byScope.set(row.scope, [...(byScope.get(row.scope) ?? []), line]);
  }
  return byScope;
}

async function lockScope(db: Queryable, workspaceId: string, sparkId: string | null) {
  if (sparkId) await lockLines(db, sparkLines(workspaceId, sparkId));
  else await lockAboutMe(db, workspaceId);
}

export async function replacementFor(
  db: Queryable,
  workspaceId: string,
  suggestion: { teammate_id: string | null; body: string },
): Promise<SavedLine | null> {
  await lockScope(db, workspaceId, suggestion.teammate_id);
  const lines = await savedLinesByScope(db, workspaceId);
  return lineToReplace(suggestion.body, lines.get(suggestion.teammate_id ?? '') ?? []);
}

interface Replaced {
  teammate_id: string | null;
  replaced_line_id: string;
  replaced_body: string;
  saved_key_hash: string;
}

async function replacedBy(db: Queryable, workspaceId: string, operationId: string) {
  const { rows } = await db.query<Replaced>(
    `SELECT teammate_id, replaced_line_id, replaced_body, saved_key_hash FROM memory_suggestions
     WHERE workspace_id = $1 AND operation_id = $2 AND status = 'accepted'
       AND replaced_line_id IS NOT NULL AND saved_key_hash IS NOT NULL`,
    [workspaceId, operationId],
  );
  return rows[0] ?? null;
}

async function restoreSparkLine(db: Queryable, replaced: Replaced, revision: number | null) {
  const { rowCount } = await db.query(
    `UPDATE teammate_memory_lines l
     SET body = $3, body_key = $4, revision = l.revision + 1, updated_at = now()
     WHERE l.teammate_id = $1 AND l.id = $2 AND l.revision = $5
       AND NOT EXISTS (SELECT 1 FROM teammate_memory_lines o
         WHERE o.teammate_id = $1 AND o.id <> $2 AND o.body_key = $4)
       AND (SELECT COALESCE(sum(length(o.body)), 0) FROM teammate_memory_lines o
         WHERE o.teammate_id = $1 AND o.id <> $2) + length($3) <= $6`,
    [
      replaced.teammate_id,
      replaced.replaced_line_id,
      replaced.replaced_body,
      memoryLineKey(replaced.replaced_body),
      revision,
      SPARK_MEMORY_MAX_CHARS,
    ],
  );
  return rowCount === 1;
}

async function restoreAboutMeLine(db: Queryable, workspaceId: string, replaced: Replaced) {
  const { rows } = await db.query<{ id: string; text: string }>(
    'SELECT id, text FROM about_me_lines WHERE workspace_id = $1',
    [workspaceId],
  );
  const line = rows.find((row) => row.id === replaced.replaced_line_id);
  if (!line) return false;
  const unchanged =
    suppressionHash(workspaceId, null, memoryLineKey(line.text)) === replaced.saved_key_hash;
  const oldKey = memoryLineKey(replaced.replaced_body);
  const others = rows.filter((row) => row.id !== line.id).map((row) => row.text);
  const taken = others.some((text) => memoryLineKey(text) === oldKey);
  const room = aboutMeUsedChars(others) + replaced.replaced_body.length <= ABOUT_ME_MAX_CHARS;
  if (!unchanged || taken || !room) return false;
  const { rows: forgotten } = await db.query(
    'SELECT 1 FROM about_me_forgotten WHERE workspace_id = $1 AND text_key = $2',
    [workspaceId, oldKey],
  );
  if (forgotten.length > 0) return false;
  await db.query(
    'UPDATE about_me_lines SET text = $3, updated_at = now() WHERE workspace_id = $1 AND id = $2',
    [workspaceId, line.id, replaced.replaced_body],
  );
  await retireSavedSuggested(db, workspaceId);
  return true;
}

export async function restoreReplaced(
  db: Queryable,
  workspaceId: string,
  receipt: ReceiptRow,
): Promise<boolean> {
  const replaced = await replacedBy(db, workspaceId, receipt.operation_id);
  if (!replaced) return false;
  await lockScope(db, workspaceId, replaced.teammate_id);
  if (replaced.teammate_id) return restoreSparkLine(db, replaced, receipt.line_revision);
  return restoreAboutMeLine(db, workspaceId, replaced);
}
