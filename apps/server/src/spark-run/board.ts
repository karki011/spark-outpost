import type { BoardCard, SparkRunStatus, WorkItem } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { boardChats, type ChatRow } from './chat-view.ts';
import { CHAT_COLUMNS, CHAT_FROM } from './run-rows.ts';
import {
  WORK_ITEM_COLUMNS,
  toWorkItemRecord,
  type WorkItemRecord,
  type WorkItemRow,
} from './work-items.ts';

export function workItemView(record: WorkItemRecord, chatStatus: SparkRunStatus): WorkItem {
  return {
    id: record.id,
    conversationId: record.conversationId,
    title: record.title,
    status: record.status,
    column: record.status === 'closed' ? 'done' : chatStatus,
    source: 'user',
    sourceKey: record.sourceKey,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    closedAt: record.closedAt?.toISOString() ?? null,
  };
}

type TrackedRow = ChatRow & WorkItemRow & { work_item_id: string };

export async function trackedCards(
  db: Queryable,
  workspaceId: string,
  condition: string,
  params: unknown[] = [],
): Promise<BoardCard[]> {
  const { rows } = await db.query<TrackedRow>(
    `SELECT ${WORK_ITEM_COLUMNS}, wi.id AS work_item_id, ${CHAT_COLUMNS} ${CHAT_FROM}
     JOIN work_items wi ON wi.conversation_id = c.id
     WHERE wi.workspace_id = $1 AND ${condition}
     ORDER BY wi.updated_at DESC, wi.id DESC`,
    [workspaceId, ...params],
  );
  const chats = await boardChats(db, rows);
  return rows.map((row, index) => {
    const chat = chats[index]!;
    return { workItem: workItemView(toWorkItemRecord(row), chat.status), chat };
  });
}
