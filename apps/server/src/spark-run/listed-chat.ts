import type { Queryable } from '../persistence/db.ts';
import { LISTED_CHAT } from '../persistence/conversation-search.ts';

export class SparkRunNotFoundError extends Error {}

export class WorkItemConflictError extends Error {}

export async function listedChat(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
  lock = false,
): Promise<{ title: string }> {
  const { rows } = await db.query<{ title: string }>(
    `SELECT c.title FROM conversations c WHERE ${LISTED_CHAT} AND c.id = $2
     ${lock ? 'FOR UPDATE OF c' : ''}`,
    [workspaceId, conversationId],
  );
  if (!rows[0]) throw new SparkRunNotFoundError('Chat not found.');
  return rows[0];
}
