import { TEAMMATE_COLORS, TEAMMATE_SHAPES } from '../../packages/contracts/src/teammates.ts';
import { withTransaction } from '../../apps/server/src/persistence/db.ts';
import { ensureLocalWorkspace } from '../../apps/server/src/persistence/conversations.ts';
import { seedRealisticAnalytics } from '../../apps/server/test/analytics-realistic.ts';
import { seedAnalyticsTurn, seedProjectChat } from '../../apps/server/test/analytics-seed.ts';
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

export async function seedMemoryImpact(): Promise<void> {
  const db = openTestDb();
  try {
    const workspaceId = await ensureLocalWorkspace(db);
    const spark = await db.query<{ id: string }>(
      `INSERT INTO teammates (id,workspace_id,name,role,face_shape,face_color) VALUES (gen_random_uuid(),$1,'Juniper','Builder',$2,$3) RETURNING id`,
      [workspaceId, TEAMMATE_SHAPES[1], TEAMMATE_COLORS[2]],
    );
    await db.query(
      `UPDATE runs SET acting_teammate_id = $1, memory_delivery = CASE
          WHEN provider <> 'codex' AND created_at >= now() - interval '12 days'
            THEN '{"aboutMe":1,"spark":0,"learned":0,"camp":0,"campKinds":[],"chars":55,"projectId":null}'::jsonb
          ELSE '{"aboutMe":0,"spark":0,"learned":0,"camp":0,"campKinds":[],"chars":0,"projectId":null}'::jsonb
        END,
        context_used = 18000 + extract(minute FROM created_at)::int * 10, context_size = 200000,
        cost_usd = COALESCE(cost_usd, 0.10),cost_source = COALESCE(cost_source, 'estimated')
        WHERE parent_run_id IS NULL`,
      [spark.rows[0]!.id],
    );
  } finally {
    await db.end();
  }
}

const MERGED_PULLS = [
  { title: 'Move the date helpers into one module', workHours: 5, openHours: 3, costUsd: 1.4 },
  { title: 'Show a clear error when the export fails', workHours: 26, openHours: 20, costUsd: 3.1 },
  { title: 'Keep the filter when a list reloads', workHours: 60, openHours: 52, costUsd: 2.25 },
];

export async function seedMergedPulls(): Promise<void> {
  const db = openTestDb();
  try {
    const workspaceId = await ensureLocalWorkspace(db);
    const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);
    for (const [index, pull] of MERGED_PULLS.entries()) {
      const merged = 24 * (index + 1);
      const number = 41 + index;
      const conversationId = await seedProjectChat(db, workspaceId, 'pantry-api');
      await seedAnalyticsTurn(db, {
        conversationId,
        createdAt: hoursAgo(merged + pull.workHours),
        costUsd: pull.costUsd,
      });
      await db.query(
        `INSERT INTO pr_watches (id, workspace_id, conversation_id, host, owner, repo, number, url,
           branch, title, opened_via, pr_state, phase, pull_created_at, merged_at)
         VALUES (gen_random_uuid(), $1, $2, 'github.com', 'pantry', 'pantry-api', $3, $4, $5, $6,
           'agent', 'merged', 'done', $7, $8)`,
        [
          workspaceId,
          conversationId,
          number,
          `https://github.com/pantry/pantry-api/pull/${number}`,
          `spark/${number}`,
          pull.title,
          hoursAgo(merged + pull.openHours),
          hoursAgo(merged),
        ],
      );
    }
  } finally {
    await db.end();
  }
}
