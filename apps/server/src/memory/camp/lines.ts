import type { CampLesson, CampSection, MemoryDestination } from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';
import type { Applied } from '../command.ts';
import { retireSavedSuggested, suppressIn } from '../suggested/store.ts';
import {
  addLineTo,
  editLineOf,
  lockLines,
  removeLineOf,
  type LineAdd,
  type LineEdit,
  type LineOwner,
  type NewLine,
} from '../line-store.ts';

export interface CampTarget {
  kind: 'camp';
  campId: string;
  expectedName: string | null;
  section: CampSection;
}

export function campLines(workspaceId: string, campId: string): LineOwner {
  return { workspaceId, kind: 'camp', id: campId };
}

export async function chatCamp(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
): Promise<{ id: string; name: string } | null> {
  const { rows } = await db.query<{ id: string; name: string }>(
    `SELECT p.id, p.name FROM conversation_projects cp
     JOIN projects p ON p.id = cp.project_id AND p.workspace_id = $1
     WHERE cp.conversation_id = $2 LIMIT 2`,
    [workspaceId, conversationId],
  );
  return rows.length === 1 ? rows[0]! : null;
}

export async function onlyCampOf(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
): Promise<{ id: string; name: string; root_path: string } | null> {
  const { rows } = await db.query<{ id: string; name: string; root_path: string }>(
    `SELECT p.id, p.name, p.root_path FROM conversation_projects cp
     JOIN projects p ON p.id = cp.project_id AND p.workspace_id = $1
     WHERE cp.conversation_id = $2 AND NOT EXISTS (
       SELECT 1 FROM crew_builder_chats b
       WHERE b.conversation_id = cp.conversation_id AND b.removed_at IS NULL)
     LIMIT 2`,
    [workspaceId, conversationId],
  );
  return rows.length === 1 ? rows[0]! : null;
}

export async function heldCampName(db: Queryable, workspaceId: string, campId: string) {
  const { rows } = await db.query<{ name: string }>(
    'SELECT name FROM projects WHERE id = $1 AND workspace_id = $2 FOR SHARE',
    [campId, workspaceId],
  );
  return rows[0]?.name ?? null;
}

async function chatIsOnlyIn(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
  campId: string,
): Promise<boolean> {
  await db.query('SELECT 1 FROM conversations WHERE id = $1 FOR UPDATE', [conversationId]);
  await db.query('SELECT 1 FROM conversation_projects WHERE conversation_id = $1 FOR SHARE', [
    conversationId,
  ]);
  return (await chatCamp(db, workspaceId, conversationId))?.id === campId;
}

async function describeLine(
  db: Queryable,
  lineId: string,
  section: CampSection,
  lesson: CampLesson | null,
): Promise<void> {
  await db.query(
    `UPDATE camp_memory_lines SET section = $2, lesson_kind = $3, lesson_fingerprint = $4
     WHERE id = $1`,
    [lineId, section, lesson?.kind ?? null, lesson?.fingerprint ?? null],
  );
}

export async function saveForCamp(
  db: Queryable,
  workspaceId: string,
  { campId, expectedName, section }: CampTarget,
  line: NewLine,
): Promise<Applied> {
  const none = { reason: null, lineId: null, lineRevision: null };
  await lockLines(db, campLines(workspaceId, campId));
  const name = await heldCampName(db, workspaceId, campId);
  if (name === null) {
    const target: MemoryDestination = { kind: 'camp', campId: null, name: null };
    return { ...none, target, outcome: 'target_mismatch', reason: 'missing' };
  }
  const target: MemoryDestination = { kind: 'camp', campId, name };
  if (expectedName !== null && expectedName !== name) {
    return { ...none, target, outcome: 'target_mismatch', reason: 'renamed' };
  }
  const { conversationId } = line;
  if (conversationId && !(await chatIsOnlyIn(db, workspaceId, conversationId, campId))) {
    const nowhere: MemoryDestination = { kind: 'camp', campId: null, name: null };
    return { ...none, target: nowhere, outcome: 'target_mismatch', reason: 'no_camp' };
  }
  const added = await addLineTo(db, campLines(workspaceId, campId), line);
  if (added.outcome === 'added') {
    await describeLine(db, added.lineId, section, null);
    await retireSavedSuggested(db, workspaceId);
    return { ...none, target, outcome: 'added', lineId: added.lineId, lineRevision: 1 };
  }
  if (added.outcome === 'duplicate') {
    return { ...none, target, outcome: 'duplicate', lineId: added.lineId };
  }
  const reason = added.outcome === 'invalid' ? added.reason : null;
  return { ...none, target, outcome: added.outcome, reason };
}

export async function addLesson(
  db: Queryable,
  workspaceId: string,
  campId: string,
  lesson: CampLesson,
): Promise<LineAdd | { outcome: 'missing' }> {
  const owner = campLines(workspaceId, campId);
  if ((await heldCampName(db, workspaceId, campId)) === null) return { outcome: 'missing' };
  await db.query('SAVEPOINT replace_lesson');
  await db.query('DELETE FROM camp_memory_lines WHERE project_id = $1 AND lesson_kind = $2', [
    campId,
    lesson.kind,
  ]);
  const added = await addLineTo(db, owner, {
    text: lesson.text,
    source: 'project',
    conversationId: null,
    messageId: null,
  });
  if (added.outcome === 'added') {
    await describeLine(db, added.lineId, 'setup', lesson);
    await retireSavedSuggested(db, workspaceId);
    await db.query('DELETE FROM camp_lessons WHERE project_id = $1 AND kind = $2', [
      campId,
      lesson.kind,
    ]);
  } else if (added.outcome !== 'duplicate') {
    await db.query('ROLLBACK TO SAVEPOINT replace_lesson');
  }
  await db.query('RELEASE SAVEPOINT replace_lesson');
  return added;
}

async function dismissLessonOf(db: Queryable, campId: string, lineId: string): Promise<void> {
  await db.query(
    `INSERT INTO camp_lessons (project_id, kind, fingerprint, kept)
     SELECT project_id, lesson_kind, lesson_fingerprint, false FROM camp_memory_lines
     WHERE id = $1 AND project_id = $2 AND lesson_kind IS NOT NULL
     ON CONFLICT (project_id, kind) DO NOTHING`,
    [lineId, campId],
  );
}

export async function editCampLine(
  db: Queryable,
  workspaceId: string,
  campId: string,
  edit: { lineId: string; text: string; section: CampSection; revision: number },
): Promise<LineEdit> {
  const edited = await editLineOf(db, campLines(workspaceId, campId), edit);
  if (edited.outcome !== 'saved') return edited;
  const reworded = edited.revision !== edit.revision;
  if (reworded) {
    await dismissLessonOf(db, campId, edit.lineId);
    await retireSavedSuggested(db, workspaceId);
  }
  const { rows } = await db.query<{ revision: number }>(
    `UPDATE camp_memory_lines
     SET section = $2, revision = $3 + 1, updated_at = now(),
       source = CASE WHEN $4 AND lesson_kind IS NOT NULL THEN 'user' ELSE source END,
       lesson_kind = CASE WHEN $4 THEN NULL ELSE lesson_kind END,
       lesson_fingerprint = CASE WHEN $4 THEN NULL ELSE lesson_fingerprint END
     WHERE id = $1 AND ($4 OR section <> $2) RETURNING revision`,
    [edit.lineId, edit.section, edit.revision, reworded],
  );
  return { ...edited, revision: rows[0]?.revision ?? edited.revision };
}

export async function removeCampLine(
  db: Queryable,
  workspaceId: string,
  campId: string,
  lineId: string,
): Promise<boolean> {
  const owner = campLines(workspaceId, campId);
  await lockLines(db, owner);
  await dismissLessonOf(db, campId, lineId);
  const removed = await removeLineOf(db, owner, lineId);
  if (!removed) return false;
  await suppressIn(db, workspaceId, { kind: 'camp', campId }, removed.key, 'removed');
  return true;
}
