import type { Queryable } from '../persistence/db.ts';
import type { CampRecipe } from './chat-prompt-text.ts';

export async function campCheckRecipes(
  db: Queryable,
  conversationId: string,
): Promise<CampRecipe[]> {
  const { rows } = await db.query<{ name: string; check_recipe: string }>(
    `SELECT p.name, p.check_recipe
     FROM conversation_projects cp JOIN projects p ON p.id = cp.project_id
     WHERE cp.conversation_id = $1 ORDER BY cp.position, cp.created_at`,
    [conversationId],
  );
  return rows
    .map((row) => ({ camp: row.name, text: row.check_recipe.trim() }))
    .filter((recipe) => recipe.text !== '');
}
