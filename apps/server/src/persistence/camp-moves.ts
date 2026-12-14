import type { CampMove, CampMoveKind, CampMoveOffer } from '@spark-outpost/contracts';
import { redactText, storableText } from '../audit/redact.ts';
import { campMoveReason } from '../threads/camp-move-line.ts';
import type { Queryable } from './db.ts';
import { newId } from './ids.ts';

export const MOVABLE_CHAT = `c.kind = 'chat' AND c.session_type <> 'terminal' AND NOT c.run_chat
  AND NOT EXISTS (SELECT 1 FROM profiles pf WHERE pf.assistant_conversation_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM threads t
                  WHERE t.conversation_id = c.id AND t.parent_conversation_id IS NOT NULL)`;

interface Camp {
  id: string;
  name: string;
}

export async function firstCamp(db: Queryable, conversationId: string): Promise<Camp | null> {
  const { rows } = await db.query<Camp>(
    `SELECT p.id, p.name FROM conversation_projects cp JOIN projects p ON p.id = cp.project_id
     WHERE cp.conversation_id = $1 ORDER BY cp.position, cp.created_at LIMIT 1`,
    [conversationId],
  );
  return rows[0] ?? null;
}

async function releaseOtherCamps(
  db: Queryable,
  conversationId: string,
  camp: Camp | null,
): Promise<void> {
  const { rowCount } = await db.query(
    `UPDATE projects SET camp_conversation_id = NULL
     WHERE camp_conversation_id = $1 AND id IS DISTINCT FROM $2`,
    [conversationId, camp?.id ?? null],
  );
  if (rowCount) await dropMovePin(db, conversationId);
}

export async function releaseLeftCamps(db: Queryable, conversationId: string): Promise<void> {
  const { rowCount } = await db.query(
    `UPDATE projects p SET camp_conversation_id = NULL
     WHERE p.camp_conversation_id = $1 AND NOT EXISTS (
       SELECT 1 FROM conversation_projects cp
       WHERE cp.conversation_id = $1 AND cp.project_id = p.id)`,
    [conversationId],
  );
  if (rowCount) await dropMovePin(db, conversationId);
}

async function dropMovePin(db: Queryable, conversationId: string): Promise<void> {
  await db.query(
    `UPDATE conversations SET pinned_at = NULL, pinned_order = NULL
     WHERE id = $1 AND EXISTS (
       SELECT 1 FROM camp_moves m WHERE m.conversation_id = $1 AND m.pinned_by_move)`,
    [conversationId],
  );
  await db.query('UPDATE camp_moves SET pinned_by_move = false WHERE conversation_id = $1', [
    conversationId,
  ]);
}

async function adopt(db: Queryable, conversationId: string, camp: Camp): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE projects p SET camp_conversation_id = $1
     WHERE p.id = $2 AND p.camp_conversation_id IS NULL
       AND EXISTS (SELECT 1 FROM conversations c WHERE c.id = $1 AND ${MOVABLE_CHAT})`,
    [conversationId, camp.id],
  );
  if (!rowCount) return false;
  const pinned = await db.query(
    'UPDATE conversations SET pinned_at = now() WHERE id = $1 AND pinned_at IS NULL',
    [conversationId],
  );
  return pinned.rowCount === 1;
}

async function undoLastMove(db: Queryable, conversationId: string): Promise<void> {
  await db.query(
    `DELETE FROM camp_moves WHERE id = (
       SELECT id FROM camp_moves WHERE conversation_id = $1
       ORDER BY created_at DESC, id DESC LIMIT 1
     )`,
    [conversationId],
  );
}

async function recordMove(
  db: Queryable,
  conversationId: string,
  from: Camp | null,
  to: Camp | null,
  pinnedByMove: boolean,
): Promise<void> {
  await db.query(
    `INSERT INTO camp_moves (id, conversation_id, run_id, from_name, to_name, pinned_by_move)
     SELECT $1, $2, (SELECT r.id FROM runs r WHERE r.conversation_id = $2
                     AND r.parent_run_id IS NULL ORDER BY r.created_at DESC, r.id DESC LIMIT 1),
       $3, $4, $5`,
    [newId(), conversationId, from?.name ?? null, to?.name ?? null, pinnedByMove],
  );
}

export async function settleCampMove(
  db: Queryable,
  conversationId: string,
  from: Camp | null,
  kind: CampMoveKind,
): Promise<void> {
  const to = await firstCamp(db, conversationId);
  await releaseOtherCamps(db, conversationId, to);
  if (kind === 'undo') await undoLastMove(db, conversationId);
  const pinned = to ? await adopt(db, conversationId, to) : false;
  if (kind === 'move' && from?.id !== to?.id) {
    await recordMove(db, conversationId, from, to, pinned);
  }
  if (kind === 'undo' && pinned) await notePinOnLastMove(db, conversationId);
}

async function notePinOnLastMove(db: Queryable, conversationId: string): Promise<void> {
  await db.query(
    `UPDATE camp_moves SET pinned_by_move = true WHERE id = (
       SELECT id FROM camp_moves WHERE conversation_id = $1
       ORDER BY created_at DESC, id DESC LIMIT 1
     )`,
    [conversationId],
  );
}

export async function listCampMoves(db: Queryable, conversationId: string): Promise<CampMove[]> {
  const { rows } = await db.query<{
    id: string;
    run_id: string;
    from_name: string | null;
    to_name: string | null;
    created_at: Date;
  }>(
    `SELECT id, run_id, from_name, to_name, created_at FROM camp_moves
     WHERE conversation_id = $1 AND run_id IS NOT NULL ORDER BY created_at, id`,
    [conversationId],
  );
  return rows.map((row) => ({
    id: row.id,
    runId: row.run_id,
    fromName: row.from_name,
    toName: row.to_name,
    createdAt: row.created_at.toISOString(),
  }));
}

function namedCamp(reason: string, camps: readonly Camp[]): string | null {
  const lower = reason.toLowerCase();
  const named = camps
    .filter((camp) => camp.name.trim() !== '')
    .filter((camp) => {
      const name = camp.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(^|[^\\w-])${name}($|[^\\w-])`).test(lower);
    })
    .sort((a, b) => b.name.length - a.name.length);
  return named[0]?.id ?? null;
}

export async function campMoveOffer(
  db: Queryable,
  conversationId: string,
): Promise<CampMoveOffer | null> {
  const { rows } = await db.query<{ run_id: string; workspace_id: string; reply: string }>(
    `SELECT r.id AS run_id, c.workspace_id, COALESCE(said.final_reply, said.content, '') AS reply
     FROM conversations c
     JOIN LATERAL (
       SELECT id, status FROM runs WHERE conversation_id = c.id AND parent_run_id IS NULL
       ORDER BY created_at DESC, id DESC LIMIT 1
     ) r ON true
     JOIN LATERAL (
       SELECT m.content, m.final_reply FROM messages m
       WHERE m.run_id = r.id AND m.role = 'assistant'
       ORDER BY m.created_at DESC, m.id DESC LIMIT 1
     ) said ON true
     WHERE c.id = $1 AND r.status = 'succeeded' AND c.archived_at IS NULL
       AND c.camp_offer_dismissed_run_id IS DISTINCT FROM r.id
       AND NOT EXISTS (SELECT 1 FROM camp_moves m WHERE m.conversation_id = c.id AND m.run_id = r.id)
       AND NOT EXISTS (SELECT 1 FROM conversation_projects cp WHERE cp.conversation_id = c.id)
       AND ${MOVABLE_CHAT}`,
    [conversationId],
  );
  const row = rows[0];
  if (!row) return null;
  const reason = campMoveReason(row.reply);
  if (reason === null) return null;
  const shown = storableText(redactText(reason));
  const camps = await db.query<Camp>('SELECT id, name FROM projects WHERE workspace_id = $1', [
    row.workspace_id,
  ]);
  return { runId: row.run_id, reason: shown, suggestedProjectId: namedCamp(shown, camps.rows) };
}

export async function dismissCampMoveOffer(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
  runId: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE conversations c SET camp_offer_dismissed_run_id = r.id
     FROM runs r WHERE c.id = $1 AND c.workspace_id = $2 AND r.id = $3
       AND r.conversation_id = c.id`,
    [conversationId, workspaceId, runId],
  );
  return rowCount === 1;
}

export async function campPromptScope(db: Queryable, conversationId: string) {
  const { rows } = await db.query<{ movable: boolean; projects: string[] }>(
    `SELECT (${MOVABLE_CHAT}) AS movable,
       ARRAY(SELECT cp.project_id FROM conversation_projects cp WHERE cp.conversation_id = c.id LIMIT 2) AS projects
     FROM conversations c WHERE c.id = $1`,
    [conversationId],
  );
  const row = rows[0];
  return {
    offersMove: row?.movable === true && row.projects.length === 0,
    projectId: row?.projects.length === 1 ? row.projects[0]! : null,
  };
}
