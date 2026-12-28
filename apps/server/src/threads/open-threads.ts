import { THREAD_STATUS_WORDS, type ChatAsk, type ThreadRow } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { threadRow, threadRows, userStartedThreadIds } from '../persistence/threads.ts';
import { oneLine } from './stated-result.ts';

export const RECENT_DONE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isOpenThread(row: Pick<ThreadRow, 'status'>): boolean {
  return row.status !== 'done';
}

export function shownThreads(rows: readonly ThreadRow[], now: Date): ThreadRow[] {
  const since = now.getTime() - RECENT_DONE_DAYS * DAY_MS;
  return rows.filter(
    (row) => isOpenThread(row) || Date.parse(row.reportedAt ?? row.startedAt ?? '') >= since,
  );
}

export const USER_STARTED_SUGGESTION =
  ' · the user started it from a suggestion; do not suggest or start it again';

export function threadLine(row: ThreadRow, userStarted = false): string {
  const pull = row.pullRequest ? ` · PR #${row.pullRequest.number}` : '';
  const branch = !row.pullRequest && row.branch ? ` · ${oneLine(row.branch)}` : '';
  const started = userStarted ? USER_STARTED_SUGGESTION : '';
  return `“${oneLine(row.title)}” (${row.id}): ${THREAD_STATUS_WORDS[row.status]}${pull}${branch}${started}`;
}

export async function reportedThreadLine(
  db: Queryable,
  ask: Pick<ChatAsk, 'kind' | 'from'>,
): Promise<string | null> {
  if (ask.kind !== 'report' || ask.from.id === null) return null;
  const row = await threadRow(db, ask.from.id);
  return row ? threadLine(row) : null;
}

function settledByUserLately(row: ThreadRow, now: Date): boolean {
  return row.settled?.by === 'user' && now.getTime() - Date.parse(row.settled.at) < DAY_MS;
}

export function settledThreadLine(row: Pick<ThreadRow, 'id' | 'title' | 'reportedAt'>): string {
  const when = row.reportedAt === null ? ' before it reported' : '';
  return `“${oneLine(row.title)}” (${row.id}): the user settled it${when}; expect no more reports and do not start it again unless asked`;
}

export async function openThreadLines(
  db: Queryable,
  parentId: string,
  now: Date = new Date(),
): Promise<string[]> {
  const rows = await threadRows(db, parentId);
  const open = rows.filter(isOpenThread);
  const byUser = await userStartedThreadIds(
    db,
    open.map((row) => row.id),
  );
  return [
    ...open.map((row) => threadLine(row, byUser.has(row.id))),
    ...rows.filter((row) => settledByUserLately(row, now)).map(settledThreadLine),
  ];
}

export async function moveOpenThreads(
  db: Queryable,
  fromParentId: string,
  toParentId: string,
): Promise<number> {
  const open = (await threadRows(db, fromParentId)).filter(isOpenThread).map((row) => row.id);
  const { rows } = await db.query<{ conversation_id: string }>(
    `UPDATE threads SET parent_conversation_id = $2,
       parent_title = (SELECT title FROM conversations WHERE id = $2)
     WHERE parent_conversation_id = $1
       AND (wrapped_up_at IS NULL OR conversation_id = ANY($3::uuid[]))
     RETURNING conversation_id`,
    [fromParentId, toParentId, open],
  );
  const moved = rows.map((row) => row.conversation_id);
  if (moved.length === 0) return 0;
  await db.query(
    `UPDATE chat_asks SET to_conversation_id = $2
     WHERE to_conversation_id = $1 AND from_conversation_id = ANY($3::uuid[])
       AND delivered_as IS NULL AND settled_at IS NULL`,
    [fromParentId, toParentId, moved],
  );
  return moved.length;
}
