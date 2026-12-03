import {
  CLOUD_CHAT_TITLE_MAX,
  sparkRunStatusSchema,
  type CloudChat,
  type CloudChatStart,
  type HostedRunView,
} from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';

interface CloudChatRow {
  id: string;
  connection_id: string | null;
  spark_name: string;
  spark_origin: string;
  title: string;
  project_id: string | null;
  last_status: string | null;
  last_working: boolean;
  start_state: CloudChatStart;
  start_error: string | null;
  created_at: Date;
  updated_at: Date;
  archived_at: Date | null;
}

export interface NewCloudChat {
  id: string;
  connectionId: string;
  sparkName: string;
  sparkOrigin: string;
  title: string;
  projectId: string | null;
  repositoryId: string | null;
  messageId: string;
  task: string;
}

export interface CloudStart {
  connectionId: string | null;
  sparkName: string;
  messageId: string | null;
  task: string | null;
  repositoryId: string | null;
  state: CloudChatStart;
  sentAt: Date;
  attempt: number;
}

export class CloudChatMissingError extends Error {}

function toChat(row: CloudChatRow): CloudChat {
  const status = sparkRunStatusSchema.safeParse(row.last_status);
  return {
    id: row.id,
    connectionId: row.connection_id,
    sparkName: row.spark_name,
    sparkOrigin: row.spark_origin,
    title: row.title,
    projectId: row.project_id,
    status: status.success ? status.data : null,
    working: row.last_working,
    start: row.start_state,
    startError: row.start_error,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    archived: row.archived_at !== null,
  };
}

const COLUMNS = `id, connection_id, spark_name, spark_origin, title, project_id, last_status,
  last_working, start_state, start_error, created_at, updated_at, archived_at`;

export async function listCloudChats(db: Db, workspaceId: string): Promise<CloudChat[]> {
  const { rows } = await db.query<CloudChatRow>(
    `SELECT ${COLUMNS} FROM cloud_chats WHERE workspace_id = $1
     ORDER BY updated_at DESC, id`,
    [workspaceId],
  );
  return rows.map(toChat);
}

export async function findCloudChat(
  db: Db,
  workspaceId: string,
  id: string,
): Promise<CloudChat | null> {
  const { rows } = await db.query<CloudChatRow>(
    `SELECT ${COLUMNS} FROM cloud_chats WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, id],
  );
  return rows[0] ? toChat(rows[0]) : null;
}

export async function cloudChat(db: Db, workspaceId: string, id: string): Promise<CloudChat> {
  const chat = await findCloudChat(db, workspaceId, id);
  if (!chat) throw new CloudChatMissingError('Cloud chat not found.');
  return chat;
}

export async function addCloudChat(
  db: Db,
  workspaceId: string,
  chat: NewCloudChat,
): Promise<CloudChat> {
  const { rows } = await db.query<CloudChatRow>(
    `INSERT INTO cloud_chats
       (id, workspace_id, connection_id, spark_name, spark_origin, title, project_id,
        repository_id, last_status, last_working, start_message_id, start_task)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'queued', true, $9, $10)
     ON CONFLICT (id) DO UPDATE SET updated_at = cloud_chats.updated_at
     RETURNING ${COLUMNS}`,
    [
      chat.id,
      workspaceId,
      chat.connectionId,
      chat.sparkName,
      chat.sparkOrigin,
      chat.title,
      chat.projectId,
      chat.repositoryId,
      chat.messageId,
      chat.task,
    ],
  );
  return toChat(rows[0]!);
}

export async function recordCloudView(
  db: Db,
  workspaceId: string,
  id: string,
  view: HostedRunView,
): Promise<void> {
  const title = [...view.title.trim()].slice(0, CLOUD_CHAT_TITLE_MAX).join('');
  await db.query(
    `UPDATE cloud_chats
     SET title = CASE WHEN renamed OR $3 = '' THEN title ELSE $3 END,
       updated_at = CASE WHEN last_status IS DISTINCT FROM $4 OR last_working <> $5
         THEN now() ELSE updated_at END,
       last_status = $4, last_working = $5
     WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, id, title, view.status, view.working],
  );
}

export async function renameCloudChat(
  db: Db,
  workspaceId: string,
  id: string,
  title: string,
): Promise<void> {
  await db.query(
    `UPDATE cloud_chats SET title = $3, renamed = true WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, id, title],
  );
}

export async function archiveCloudChat(
  db: Db,
  workspaceId: string,
  id: string,
  archived: boolean,
): Promise<void> {
  await db.query(
    `UPDATE cloud_chats SET archived_at = CASE WHEN $3 THEN COALESCE(archived_at, now()) END
     WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, id, archived],
  );
}

export async function deleteCloudChat(db: Db, workspaceId: string, id: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `DELETE FROM cloud_chats WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, id],
  );
  return (rowCount ?? 0) > 0;
}

export async function cloudStartOf(db: Db, workspaceId: string, id: string): Promise<CloudStart> {
  const { rows } = await db.query<{
    connection_id: string | null;
    spark_name: string;
    start_message_id: string | null;
    start_task: string | null;
    repository_id: string | null;
    start_state: CloudChatStart;
    start_sent_at: Date;
    start_attempt: number;
  }>(
    `SELECT connection_id, spark_name, start_message_id, start_task, repository_id, start_state,
       start_sent_at, start_attempt
     FROM cloud_chats WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, id],
  );
  const row = rows[0];
  if (!row) throw new CloudChatMissingError('Cloud chat not found.');
  return {
    connectionId: row.connection_id,
    sparkName: row.spark_name,
    messageId: row.start_message_id,
    task: row.start_task,
    repositoryId: row.repository_id,
    state: row.start_state,
    sentAt: row.start_sent_at,
    attempt: row.start_attempt,
  };
}

export async function markCloudStart(
  db: Db,
  workspaceId: string,
  id: string,
  state: CloudChatStart,
  error: string | null = null,
): Promise<void> {
  await db.query(
    `UPDATE cloud_chats
     SET start_state = $3, start_error = $4,
       start_sent_at = CASE WHEN $3 = 'starting' THEN now() ELSE start_sent_at END,
       start_attempt = CASE WHEN $3 = 'starting' THEN start_attempt + 1 ELSE start_attempt END,
       updated_at = now()
     WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, id, state, error?.slice(0, 300) ?? null],
  );
}

export async function failCloudStart(
  db: Db,
  workspaceId: string,
  id: string,
  attempt: number,
  error: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE cloud_chats SET start_state = 'failed', start_error = $4, updated_at = now()
     WHERE workspace_id = $1 AND id = $2 AND start_state = 'starting' AND start_attempt = $3`,
    [workspaceId, id, attempt, error.slice(0, 300)],
  );
  return (rowCount ?? 0) > 0;
}

export async function relinkCloudChats(
  db: Db,
  workspaceId: string,
  connectionId: string,
  origin: string,
): Promise<void> {
  await db.query(
    `UPDATE cloud_chats SET connection_id = $2
     WHERE workspace_id = $1 AND connection_id IS NULL AND spark_origin = $3`,
    [workspaceId, connectionId, origin],
  );
}
