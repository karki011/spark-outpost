import { campConversationTitle } from '@spark-outpost/contracts';
import { ProjectNotFoundError } from '../projects/projects.ts';
import { leadNewCampConversation } from './camp-leader.ts';
import { withTransaction, type Db, type Queryable } from './db.ts';
import { newId } from './ids.ts';

async function reopen(db: Queryable, conversationId: string): Promise<void> {
  await db.query(
    `UPDATE conversations SET
       pinned_at = COALESCE(pinned_at, now()),
       restored_at = CASE WHEN archived_at IS NOT NULL THEN now() ELSE restored_at END,
       archived_at = NULL,
       auto_archived_days = NULL
     WHERE id = $1`,
    [conversationId],
  );
}

async function create(
  db: Queryable,
  workspaceId: string,
  projectId: string,
  campName: string,
): Promise<string> {
  const id = newId();
  await db.query(
    `INSERT INTO conversations (id, workspace_id, title, title_source, pinned_at)
     VALUES ($1, $2, $3, 'user', now())`,
    [id, workspaceId, campConversationTitle(campName)],
  );
  await db.query(
    `INSERT INTO conversation_projects (conversation_id, project_id, position) VALUES ($1, $2, 0)`,
    [id, projectId],
  );
  await db.query('UPDATE projects SET camp_conversation_id = $2 WHERE id = $1', [projectId, id]);
  await leadNewCampConversation(db, workspaceId, projectId, id);
  return id;
}

export async function openCampConversation(
  db: Db,
  workspaceId: string,
  projectId: string,
): Promise<string> {
  return withTransaction(db, async (client) => {
    const { rows } = await client.query<{ name: string; camp_conversation_id: string | null }>(
      `SELECT name, camp_conversation_id FROM projects
       WHERE id = $1 AND workspace_id = $2 FOR UPDATE`,
      [projectId, workspaceId],
    );
    const project = rows[0];
    if (!project) throw new ProjectNotFoundError();
    if (project.camp_conversation_id) {
      await reopen(client, project.camp_conversation_id);
      return project.camp_conversation_id;
    }
    return create(client, workspaceId, projectId, project.name);
  });
}

export async function isCampConversation(db: Queryable, conversationId: string): Promise<boolean> {
  const { rowCount } = await db.query('SELECT 1 FROM projects WHERE camp_conversation_id = $1', [
    conversationId,
  ]);
  return rowCount === 1;
}

export async function carryCampConversation(
  db: Queryable,
  fromConversationId: string,
  toConversationId: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    'UPDATE projects SET camp_conversation_id = $2 WHERE camp_conversation_id = $1',
    [fromConversationId, toConversationId],
  );
  if (!rowCount) return false;
  await db.query(
    `UPDATE conversations c SET pinned_at = COALESCE(old.pinned_at, now()),
       pinned_order = old.pinned_order
     FROM conversations old WHERE c.id = $2 AND old.id = $1`,
    [fromConversationId, toConversationId],
  );
  await db.query('UPDATE conversations SET pinned_at = NULL, pinned_order = NULL WHERE id = $1', [
    fromConversationId,
  ]);
  return true;
}
