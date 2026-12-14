import {
  TEAMMATE_FOLLOWED_FIELDS,
  translateMode,
  type CampLeaderNoteKind,
  type Teammate,
  type UpdateChatSettingsRequest,
  type UpdateTeammateRequest,
} from '@spark-outpost/contracts';
import type { StoredSparkBrief } from '../crew/spark-brief.ts';
import { ProjectNotFoundError } from '../projects/projects.ts';
import { resolveChatSettings, updateChatSettings } from './chat-settings.ts';
import { withTransaction, type Db, type Queryable } from './db.ts';
import { InvalidDefaultError } from './setup.ts';
import { getTeammate } from './teammates.ts';

export async function campLeaderBrief(
  db: Queryable,
  conversationId: string,
): Promise<StoredSparkBrief | null> {
  const { rows } = await db.query<StoredSparkBrief>(
    `SELECT t.id, t.name, t.role, t.instructions,
       t.instructions_moved_at IS NOT NULL AS "instructionsMoved",
       t.instructions_path AS "instructionsPath"
     FROM projects p
     JOIN teammates t ON t.id = p.camp_leader_teammate_id
     WHERE p.camp_conversation_id = $1`,
    [conversationId],
  );
  return rows[0] ?? null;
}

async function leaderAgent(
  db: Queryable,
  conversationId: string,
  leader: Teammate,
): Promise<UpdateChatSettingsRequest | null> {
  if (!leader.provider) return null;
  const current = await resolveChatSettings(db, conversationId);
  if (current.provider === leader.provider) {
    const named: UpdateChatSettingsRequest = { provider: leader.provider };
    if (leader.model) named.model = leader.model;
    if (leader.effort) named.effort = leader.effort;
    if (leader.agentMode) named.agentMode = leader.agentMode;
    return named;
  }
  const agentMode =
    leader.agentMode ?? translateMode(current.provider, current.agentMode, leader.provider);
  return {
    provider: leader.provider,
    model: leader.model,
    effort: leader.effort,
    ...(agentMode ? { agentMode } : {}),
  };
}

export async function applyLeaderAgent(
  db: Queryable,
  conversationId: string,
  leader: Teammate,
): Promise<boolean> {
  const update = await leaderAgent(db, conversationId, leader);
  if (!update) return true;
  try {
    await updateChatSettings(db, conversationId, update);
    return true;
  } catch (error) {
    if (error instanceof InvalidDefaultError) return false;
    throw error;
  }
}

async function note(
  db: Queryable,
  conversationId: string,
  kind: CampLeaderNoteKind,
  name: string,
): Promise<void> {
  await db.query(
    `INSERT INTO chat_notes (conversation_id, kind, name)
     SELECT $1, $2, $3 WHERE EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = $1)`,
    [conversationId, kind, name],
  );
}

interface CampRow {
  camp_conversation_id: string | null;
  camp_leader_teammate_id: string | null;
  leader_name: string | null;
}

export interface CampLeaderChange {
  changed: boolean;
  agentApplied: boolean;
}

export async function setCampLeader(
  db: Db,
  workspaceId: string,
  projectId: string,
  teammateId: string | null,
): Promise<CampLeaderChange> {
  return withTransaction(db, async (client) => {
    const { rows } = await client.query<CampRow>(
      `SELECT p.camp_conversation_id, p.camp_leader_teammate_id,
         (SELECT t.name FROM teammates t WHERE t.id = p.camp_leader_teammate_id) AS leader_name
       FROM projects p WHERE p.id = $1 AND p.workspace_id = $2 FOR UPDATE OF p`,
      [projectId, workspaceId],
    );
    const camp = rows[0];
    if (!camp) throw new ProjectNotFoundError();
    if (camp.camp_leader_teammate_id === teammateId) return { changed: false, agentApplied: true };
    const leader = teammateId ? await getTeammate(client, workspaceId, teammateId) : null;
    await client.query('UPDATE projects SET camp_leader_teammate_id = $2 WHERE id = $1', [
      projectId,
      teammateId,
    ]);
    const conversationId = camp.camp_conversation_id;
    if (!conversationId) return { changed: true, agentApplied: true };
    if (!leader) {
      await note(client, conversationId, 'camp_leader_cleared', camp.leader_name ?? 'The Spark');
      return { changed: true, agentApplied: true };
    }
    const agentApplied = await applyLeaderAgent(client, conversationId, leader);
    await note(client, conversationId, 'camp_leader', leader.name);
    return { changed: true, agentApplied };
  });
}

export async function leadNewCampConversation(
  db: Queryable,
  workspaceId: string,
  projectId: string,
  conversationId: string,
): Promise<void> {
  const { rows } = await db.query<{ id: string | null }>(
    'SELECT camp_leader_teammate_id AS id FROM projects WHERE id = $1 AND workspace_id = $2',
    [projectId, workspaceId],
  );
  const leaderId = rows[0]?.id;
  if (!leaderId) return;
  await applyLeaderAgent(db, conversationId, await getTeammate(db, workspaceId, leaderId));
}

export async function followLeaderSettings(
  db: Db,
  workspaceId: string,
  leader: Teammate,
  update: UpdateTeammateRequest,
): Promise<string[]> {
  if (!TEAMMATE_FOLLOWED_FIELDS.some((field) => update[field] !== undefined)) return [];
  return withTransaction(db, (client) => followLeaderSettingsIn(client, workspaceId, leader));
}

export async function followLeaderSettingsIn(
  client: Queryable,
  workspaceId: string,
  leader: Teammate,
): Promise<string[]> {
  if (!leader.provider) return [];
  const { rows } = await client.query<{ id: string }>(
    `SELECT c.id FROM projects p
     JOIN conversations c ON c.id = p.camp_conversation_id
     WHERE p.workspace_id = $1 AND p.camp_leader_teammate_id = $2 AND c.archived_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM runs r WHERE r.conversation_id = c.id
           AND r.status IN ('queued', 'running', 'awaiting_approval')
       )
     ORDER BY c.id FOR UPDATE OF c`,
    [workspaceId, leader.id],
  );
  const followed: string[] = [];
  for (const { id } of rows) {
    if (await applyLeaderAgent(client, id, leader)) followed.push(id);
  }
  if (followed.length === 0) return followed;
  await client.query(
    `INSERT INTO chat_notes (conversation_id, kind, name)
     SELECT c.id, 'spark_settings', $2 FROM conversations c
     WHERE c.id = ANY($1::uuid[])
       AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id)`,
    [followed, leader.name],
  );
  return followed;
}
