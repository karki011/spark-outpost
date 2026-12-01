import {
  BOARD_RECENT_DAYS,
  SPARK_RUN_STATUS_ORDER,
  type BoardCard,
  type BoardChat,
  type SparkRunBoardResponse,
  type SparkRunStatus,
  type WorkItem,
} from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { LISTED_CHAT } from '../persistence/conversation-search.ts';
import { boardChats, type ChatRow } from './chat-view.ts';
import { CHAT_COLUMNS, CHAT_FROM } from './run-rows.ts';
import {
  WORK_ITEM_COLUMNS,
  toWorkItemRecord,
  type WorkItemRecord,
  type WorkItemRow,
} from './work-items.ts';

const RECENT = `now() - make_interval(days => ${BOARD_RECENT_DAYS})`;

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

async function untrackedChats(db: Queryable, workspaceId: string): Promise<BoardChat[]> {
  const { rows } = await db.query<ChatRow & { work_item_id: null }>(
    `SELECT NULL::uuid AS work_item_id, ${CHAT_COLUMNS} ${CHAT_FROM}
     WHERE ${LISTED_CHAT}
       AND NOT EXISTS (SELECT 1 FROM work_items tracked WHERE tracked.conversation_id = c.id)
       AND latest.created_at >= ${RECENT}
     ORDER BY latest.created_at DESC, c.id DESC`,
    [workspaceId],
  );
  return boardChats(db, rows);
}

export async function sparkRunBoard(
  db: Queryable,
  workspaceId: string,
): Promise<SparkRunBoardResponse> {
  const cards = await trackedCards(
    db,
    workspaceId,
    `(wi.status = 'open' OR wi.closed_at >= ${RECENT})`,
  );
  const noWorkItem = await untrackedChats(db, workspaceId);
  const columns = SPARK_RUN_STATUS_ORDER.map((status) => ({
    status,
    cards: cards.filter((card) => card.workItem.column === status),
  }));
  return { columns, noWorkItem, recentDays: BOARD_RECENT_DAYS };
}
