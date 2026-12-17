import type { Queryable } from '../persistence/db.ts';

export async function campCheckRecipe(db: Queryable, conversationId: string): Promise<string> {
  const { rows } = await db.query<{ check_recipe: string }>(
    `SELECT p.check_recipe
     FROM conversation_projects cp JOIN projects p ON p.id = cp.project_id
     WHERE cp.conversation_id = $1 ORDER BY cp.position, cp.created_at LIMIT 1`,
    [conversationId],
  );
  return rows[0]?.check_recipe.trim() ?? '';
}
