import {
  WORK_ITEM_TITLE_MAX,
  type CreateWorkItemRequest,
  type UpdateWorkItemRequest,
  type WorkEventKind,
  type WorkItemStatus,
} from '@spark-outpost/contracts';
import { withTransaction, type Db, type Queryable } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import { auditChatChange } from './audit.ts';
import { SparkRunNotFoundError, WorkItemConflictError, listedChat } from './listed-chat.ts';

export interface WorkItemRecord {
  id: string;
  conversationId: string;
  title: string;
  status: WorkItemStatus;
  sourceKey: string | null;
  createdAt: Date;
  updatedAt: Date;
  closedAt: Date | null;
}

export interface WorkItemRow {
  id: string;
  conversation_id: string;
  title: string;
  status: WorkItemStatus;
  source_key: string | null;
  created_at: Date;
  updated_at: Date;
  closed_at: Date | null;
}

export const WORK_ITEM_COLUMNS = `wi.id, wi.conversation_id, wi.title, wi.status, wi.source_key,
  wi.created_at, wi.updated_at, wi.closed_at`;

export function toWorkItemRecord(row: WorkItemRow): WorkItemRecord {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    title: row.title,
    status: row.status,
    sourceKey: row.source_key,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    closedAt: row.closed_at,
  };
}

export interface WorkEventRow {
  kind: WorkEventKind;
  cause: 'user';
  created_at: Date;
}

async function addEvent(client: Queryable, workItemId: string, kind: WorkEventKind) {
  await client.query(
    `INSERT INTO work_events (id, work_item_id, kind, cause) VALUES ($1, $2, $3, 'user')`,
    [newId(), workItemId, kind],
  );
}

export async function workItemEvents(db: Queryable, workItemId: string): Promise<WorkEventRow[]> {
  const { rows } = await db.query<WorkEventRow>(
    `SELECT kind, cause, created_at FROM work_events
     WHERE work_item_id = $1 ORDER BY created_at, id`,
    [workItemId],
  );
  return rows;
}

export async function findWorkItem(
  db: Queryable,
  workspaceId: string,
  id: string,
  lock = false,
): Promise<WorkItemRecord> {
  const { rows } = await db.query<WorkItemRow>(
    `SELECT ${WORK_ITEM_COLUMNS} FROM work_items wi
     WHERE wi.id = $1 AND wi.workspace_id = $2 ${lock ? 'FOR UPDATE' : ''}`,
    [id, workspaceId],
  );
  if (!rows[0]) throw new SparkRunNotFoundError('Work item not found.');
  return toWorkItemRecord(rows[0]);
}

function defaultTitle(chatTitle: string): string {
  const title = chatTitle.trim().slice(0, WORK_ITEM_TITLE_MAX).trim();
  return title === '' ? 'Untitled' : title;
}

export async function createWorkItem(
  db: Db,
  workspaceId: string,
  request: CreateWorkItemRequest,
): Promise<WorkItemRecord> {
  const created = await withTransaction(db, async (client) => {
    const chat = await listedChat(client, workspaceId, request.conversationId, true);
    const id = newId();
    const { rows } = await client.query<WorkItemRow>(
      `INSERT INTO work_items AS wi (id, workspace_id, conversation_id, title, source)
       VALUES ($1, $2, $3, $4, 'user')
       ON CONFLICT (conversation_id) DO NOTHING
       RETURNING ${WORK_ITEM_COLUMNS}`,
      [id, workspaceId, request.conversationId, request.title ?? defaultTitle(chat.title)],
    );
    if (!rows[0]) throw new WorkItemConflictError('This chat is already tracked.');
    await addEvent(client, id, 'opened');
    return toWorkItemRecord(rows[0]);
  });
  await auditChatChange(db, created.conversationId, {
    action: 'work_item',
    event: 'opened',
    workItemId: created.id,
  });
  return created;
}

function statusEvent(from: WorkItemStatus, to: WorkItemStatus | undefined): WorkEventKind | null {
  if (to === undefined || to === from) return null;
  return to === 'closed' ? 'closed' : 'reopened';
}

export async function updateWorkItem(
  db: Db,
  workspaceId: string,
  id: string,
  request: UpdateWorkItemRequest,
): Promise<WorkItemRecord> {
  const { item, events } = await withTransaction(db, async (client) => {
    const current = await findWorkItem(client, workspaceId, id, true);
    const events: WorkEventKind[] = [];
    if (request.title !== undefined && request.title !== current.title) {
      events.push('title_changed');
    }
    const status = statusEvent(current.status, request.status);
    if (status) events.push(status);
    if (events.length === 0) return { item: current, events };
    const { rows } = await client.query<WorkItemRow>(
      `UPDATE work_items wi SET title = $2, status = $3, updated_at = now(),
         closed_at = CASE WHEN $3 = 'closed' THEN COALESCE(wi.closed_at, now()) END
       WHERE wi.id = $1 RETURNING ${WORK_ITEM_COLUMNS}`,
      [id, request.title ?? current.title, request.status ?? current.status],
    );
    for (const kind of events) await addEvent(client, id, kind);
    return { item: toWorkItemRecord(rows[0]!), events };
  });
  for (const kind of events) {
    await auditChatChange(db, item.conversationId, {
      action: 'work_item',
      event: kind,
      workItemId: id,
    });
  }
  return item;
}

export async function deleteWorkItem(db: Db, workspaceId: string, id: string): Promise<void> {
  const removed = await withTransaction(db, async (client) => {
    const current = await findWorkItem(client, workspaceId, id, true);
    await client.query('DELETE FROM work_items WHERE id = $1', [id]);
    return current;
  });
  await auditChatChange(db, removed.conversationId, {
    action: 'work_item',
    event: 'removed',
    workItemId: id,
  });
}
