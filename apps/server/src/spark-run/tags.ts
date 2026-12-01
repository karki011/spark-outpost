import type { Tag } from '@spark-outpost/contracts';
import { withTransaction, type Db, type Queryable } from '../persistence/db.ts';
import { auditChatChange } from './audit.ts';
import { listedChat } from './listed-chat.ts';
import { userTagsOf } from './run-view.ts';

export async function chatTags(db: Queryable, conversationId: string): Promise<Tag[]> {
  const { rows } = await db.query<{ tags: unknown }>(
    `SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'value', value) ORDER BY key),
       '[]'::jsonb) AS tags
     FROM conversation_tags WHERE conversation_id = $1`,
    [conversationId],
  );
  return userTagsOf(rows[0]?.tags);
}

export async function getChatTags(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
): Promise<Tag[]> {
  await listedChat(db, workspaceId, conversationId);
  return chatTags(db, conversationId);
}

export async function replaceChatTags(
  db: Db,
  workspaceId: string,
  conversationId: string,
  tags: Tag[],
): Promise<Tag[]> {
  const saved = await withTransaction(db, async (client) => {
    await listedChat(client, workspaceId, conversationId, true);
    await client.query('DELETE FROM conversation_tags WHERE conversation_id = $1', [
      conversationId,
    ]);
    if (tags.length > 0) {
      await client.query(
        `INSERT INTO conversation_tags (conversation_id, key, value)
         SELECT $1, tag.key, tag.value
         FROM jsonb_to_recordset($2::jsonb) AS tag(key text, value text)`,
        [conversationId, JSON.stringify(tags)],
      );
    }
    return chatTags(client, conversationId);
  });
  await auditChatChange(db, conversationId, {
    action: 'tags_replaced',
    keys: saved.map((tag) => tag.key),
  });
  return saved;
}
