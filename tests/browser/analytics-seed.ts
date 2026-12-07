import { withTransaction } from '../../apps/server/src/persistence/db.ts';
import { ensureLocalWorkspace } from '../../apps/server/src/persistence/conversations.ts';
import { seedRealisticAnalytics } from '../../apps/server/test/analytics-realistic.ts';
import { openTestDb } from './database.ts';

export async function seedAnalytics(days = 90): Promise<number> {
  const db = openTestDb();
  try {
    const workspaceId = await ensureLocalWorkspace(db);
    return await withTransaction(db, (client) =>
      seedRealisticAnalytics(client, workspaceId, { days }),
    );
  } finally {
    await db.end();
  }
}

const SEEDED_SUGGESTIONS = [
  {
    kind: 'about_me',
    title: 'Small pull requests',
    why: 'You said you like small pull requests.',
    text: 'I prefer small pull requests with one change each.',
    habit: 'preference',
  },
  {
    kind: 'draft_skill',
    title: 'Lint before commit',
    why: 'You keep asking agents to run the linter before they commit.',
    text: 'Use before any commit.\n1. Run the linter.\n2. Fix what it reports.',
    habit: 'repeated_instruction',
  },
];

export async function seedChatSuggestions(): Promise<void> {
  const db = openTestDb();
  try {
    const workspaceId = await ensureLocalWorkspace(db);
    const { rows: typed } = await db.query<{ id: string; conversation_id: string }>(
      `SELECT DISTINCT ON (m.conversation_id) m.id, m.conversation_id
       FROM messages m JOIN conversations c ON c.id = m.conversation_id
       WHERE c.workspace_id = $1 AND c.kind = 'chat' AND m.role = 'user'
       ORDER BY m.conversation_id, m.created_at LIMIT 4`,
      [workspaceId],
    );
    for (const message of typed) {
      await db.query(
        `INSERT INTO chat_reviews (conversation_id, workspace_id, prompt_version, state, outcome,
           reviewed_through, labelled_through)
         VALUES ($1, $2, 1, 'labelled', 'completed', now(), now())`,
        [message.conversation_id, workspaceId],
      );
    }
    for (const [index, suggestion] of SEEDED_SUGGESTIONS.entries()) {
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO chat_suggestions (id, workspace_id, kind, title, why, text)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5) RETURNING id`,
        [workspaceId, suggestion.kind, suggestion.title, suggestion.why, suggestion.text],
      );
      for (const message of typed.slice(index * 2, index * 2 + 2)) {
        await db.query(
          `WITH habit AS (
             INSERT INTO chat_review_habits (id, workspace_id, conversation_id, message_id, kind, text)
             VALUES (gen_random_uuid(), $1, $2, $3, $4, $5) RETURNING id)
           INSERT INTO chat_suggestion_habits (suggestion_id, habit_id) SELECT $6, id FROM habit`,
          [
            workspaceId,
            message.conversation_id,
            message.id,
            suggestion.habit,
            suggestion.why,
            rows[0]!.id,
          ],
        );
      }
    }
  } finally {
    await db.end();
  }
}
