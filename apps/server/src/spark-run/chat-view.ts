import type { BoardChat, SparkRun } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { sparkRunsByIds } from './run-list.ts';
import { runTags, statusOf, userTagsOf, wayOf } from './run-view.ts';

export interface ChatRow {
  chat_id: string;
  chat_title: string;
  chat_archived: boolean;
  latest_run_id: string | null;
  sub_chat_started: boolean | null;
  task_queued: boolean;
  terminal_waiting: boolean;
  pull_state: string | null;
  kept_changes: boolean;
  user_tags: unknown;
}

function boardChat(row: ChatRow, latestRun: SparkRun | null, workItemId: string | null): BoardChat {
  const status = statusOf(latestRun?.runStatus ?? null, {
    started: row.sub_chat_started ?? (latestRun !== null || row.task_queued),
    archived: row.chat_archived,
    needsInput: (latestRun?.waitingCard ?? null) !== null || row.terminal_waiting,
    taskQueued: row.task_queued,
    pullState: row.pull_state,
    keptChanges: row.kept_changes,
  });
  return {
    conversationId: row.chat_id,
    chatTitle: row.chat_title,
    chatArchived: row.chat_archived,
    status,
    latestRun,
    tags: runTags(userTagsOf(row.user_tags), {
      provider: latestRun?.provider ?? null,
      model: latestRun?.model ?? null,
      source: latestRun?.source ?? null,
      way: wayOf(workItemId),
      outcome: status,
    }),
  };
}

export async function boardChats(
  db: Queryable,
  rows: (ChatRow & { work_item_id: string | null })[],
): Promise<BoardChat[]> {
  const latestIds = rows.flatMap((row) => (row.latest_run_id ? [row.latest_run_id] : []));
  const latest = await sparkRunsByIds(db, latestIds);
  return rows.map((row) =>
    boardChat(
      row,
      row.latest_run_id ? (latest.get(row.latest_run_id) ?? null) : null,
      row.work_item_id,
    ),
  );
}
