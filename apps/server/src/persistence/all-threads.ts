import {
  campThreadStatus,
  type CampThreadRow,
  type ConversationSummary,
  type ThreadStatus,
} from '@spark-outpost/contracts';
import { resolveChatSettingsOf } from './chat-settings.ts';
import { withChatBranches } from './chat-worktrees.ts';
import { LISTED_CHAT } from './conversation-search.ts';
import type { Queryable } from './db.ts';
import { withNativeTerminals } from './native-terminals.ts';
import { toConversationSummary, type ConversationSummaryRow } from './rows.ts';
import { summaryQuery } from './summary-query.ts';
import { pullRequestsOf, userStartedThreadIds } from './threads.ts';

export interface AllThreadsFilter {
  statuses: readonly ThreadStatus[];
  camp: string | null;
}

interface CampChatRow {
  id: string;
  camp_id: string;
  camp_name: string;
}

const FIRST_CAMP = `(
    SELECT cp.project_id FROM conversation_projects cp
    WHERE cp.conversation_id = c.id ORDER BY cp.position, cp.created_at LIMIT 1
  )`;

async function campChats(
  db: Queryable,
  workspaceId: string,
  camp: string | null,
): Promise<CampChatRow[]> {
  const { rows } = await db.query<CampChatRow>(
    `SELECT c.id, camp.id AS camp_id, camp.name AS camp_name
     FROM conversations c
     JOIN projects camp ON camp.id = ${FIRST_CAMP}
     WHERE ${LISTED_CHAT} AND c.archived_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM projects home WHERE home.camp_conversation_id = c.id)
       AND ($2::uuid IS NULL OR camp.id = $2::uuid)`,
    [workspaceId, camp],
  );
  return rows;
}

async function summariesOf(db: Queryable, ids: readonly string[]) {
  const { rows } = await db.query<ConversationSummaryRow>(
    `${summaryQuery} WHERE c.id = ANY($1::uuid[])`,
    [ids],
  );
  const summaries = await withNativeTerminals(db, rows.map(toConversationSummary));
  return withChatBranches(db, summaries);
}

function newestFirst(a: ConversationSummary, b: ConversationSummary): number {
  return b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id);
}

export async function listAllThreads(
  db: Queryable,
  workspaceId: string,
  filter: AllThreadsFilter,
): Promise<CampThreadRow[]> {
  const chats = await campChats(db, workspaceId, filter.camp);
  if (chats.length === 0) return [];
  const ids = chats.map((chat) => chat.id);
  const camps = new Map(chats.map((chat) => [chat.id, { id: chat.camp_id, name: chat.camp_name }]));
  const [summaries, pulls, settings, byUser] = await Promise.all([
    summariesOf(db, ids),
    pullRequestsOf(db, ids),
    resolveChatSettingsOf(db, workspaceId, ids),
    userStartedThreadIds(db, ids),
  ]);
  const wanted = new Set(filter.statuses);
  return summaries.toSorted(newestFirst).flatMap((chat) => {
    const status = campThreadStatus(chat);
    if (wanted.size > 0 && !wanted.has(status)) return [];
    const chosen = chat.terminal ? null : settings.get(chat.id);
    return [
      {
        id: chat.id,
        title: chat.title,
        camp: camps.get(chat.id)!,
        status,
        branch: chat.branch ?? null,
        pullRequest: pulls.get(chat.id) ?? null,
        level: chosen?.level ?? null,
        provider: chat.terminal?.provider ?? chosen?.provider ?? null,
        model: chosen?.model ?? null,
        startedBy: chat.parent ?? null,
        startedByYou: byUser.has(chat.id),
        updatedAt: chat.updatedAt,
      },
    ];
  });
}
