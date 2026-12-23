import type { Queryable } from './db.ts';

export async function pruneEmptyConversations(db: Queryable, workspaceId: string): Promise<void> {
  await db.query(
    `DELETE FROM conversations c WHERE c.workspace_id = $1
       AND c.updated_at < now() - interval '1 day'
       AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id)
       AND NOT EXISTS (SELECT 1 FROM native_terminal_sessions t WHERE t.conversation_id = c.id)
       AND NOT EXISTS (SELECT 1 FROM threads sc WHERE sc.conversation_id = c.id)
       AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.camp_conversation_id = c.id)`,
    [workspaceId],
  );
}
