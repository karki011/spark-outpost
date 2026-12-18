import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { conversationDetailSchema } from '@spark-outpost/contracts';
import { listAttentionItems } from '../src/persistence/attention-items.ts';
import { ensureLocalWorkspace, getConversationDetail } from '../src/persistence/conversations.ts';
import type { Db } from '../src/persistence/db.ts';
import { runMigrations } from '../src/persistence/migrate.ts';
import { getRun } from '../src/persistence/runs.ts';
import { migratedUpTo, oldConversation } from './migration-support.ts';

const DROP_SLACK_MIGRATION = '0366_drop_slack.sql';
const SLACK_TABLES = [
  'slack_connections',
  'slack_channels',
  'slack_deliveries',
  'slack_events',
  'slack_chat_threads',
  'slack_context_items',
  'slack_direct_conversations',
  'slack_direct_chats',
  'slack_mentions',
];

const POST_SLACK = {
  action: 'post_slack',
  channel: { id: 'C0123456', name: 'eng' },
  threadTs: null,
  permalink: null,
  body: 'Build is green',
};

async function run(db: Db, chat: string, status: string, source: string): Promise<string> {
  const messageId = randomUUID();
  const runId = randomUUID();
  await db.query(
    `INSERT INTO messages (id, conversation_id, role, content) VALUES ($1, $2, 'user', 'Hello')`,
    [messageId, chat],
  );
  await db.query(
    `INSERT INTO runs (id, conversation_id, user_message_id, provider, status, source, finished_at)
     VALUES ($1, $2, $3, 'fake', $4, $5, CASE WHEN $4 = 'succeeded' THEN now() END)`,
    [runId, chat, messageId, status, source],
  );
  return runId;
}

async function card(db: Db, runId: string, sparkAction: unknown, status: string): Promise<string> {
  const id = randomUUID();
  await db.query(
    `INSERT INTO approvals (id, run_id, tool_call_id, kind, title, payload, payload_hash, options,
       status, decided_at)
     VALUES ($1, $2, $3, 'other', 'A card', $4, 'sha256:x', '[]', $5,
       CASE WHEN $5 = 'pending' THEN NULL ELSE now() END)`,
    [
      id,
      runId,
      `call-${id}`,
      JSON.stringify({
        command: null,
        cwd: null,
        paths: [],
        diffs: [],
        truncated: false,
        ...(sparkAction ? { sparkAction } : {}),
      }),
      status,
    ],
  );
  return id;
}

async function exists(db: Db, table: string): Promise<boolean> {
  const { rows } = await db.query<{ found: boolean }>(
    `SELECT to_regclass(current_schema() || '.' || $1) IS NOT NULL AS found`,
    [table],
  );
  return rows[0]!.found;
}

async function seedSlack(db: Db) {
  const workspaceId = await ensureLocalWorkspace(db);
  const chat = (await oldConversation(db, workspaceId)).id;
  const other = (await oldConversation(db, workspaceId)).id;
  await db.query(
    `INSERT INTO slack_connections (workspace_id, team_id, team_name, team_url, bot_user_id,
       bot_name)
     VALUES ($1, 'T1', 'Acme', 'https://acme.slack.com/', 'B1', 'spark')`,
    [workspaceId],
  );
  const mentionId = randomUUID();
  await db.query(
    `INSERT INTO slack_mentions (id, workspace_id, channel_id, ts, author_name, place, permalink,
       mentioned_at)
     VALUES ($1, $2, 'C0123456', '1700000000.000100', 'Ada', '#eng',
       'https://acme.slack.com/archives/C0123456/p1700000000000100', now())`,
    [mentionId, workspaceId],
  );
  const startedFromSlack = await run(db, chat, 'succeeded', 'slack');
  const waitingOnPost = await run(db, chat, 'awaiting_approval', 'ui');
  const waitingOnBoth = await run(db, other, 'awaiting_approval', 'ui');
  const pendingPost = await card(db, waitingOnPost, POST_SLACK, 'pending');
  const donePost = await card(db, startedFromSlack, POST_SLACK, 'allowed');
  await card(db, waitingOnBoth, POST_SLACK, 'pending');
  const otherCard = await card(db, waitingOnBoth, null, 'pending');
  await db.query(
    `INSERT INTO attention_marks (workspace_id, key, conversation_id)
     VALUES ($1, 'slack-mention:' || $2::text, NULL), ($1, 'approval:' || $3::text, $5),
       ($1, 'approval:' || $4::text, $6)`,
    [workspaceId, mentionId, pendingPost, otherCard, chat, other],
  );
  return {
    workspaceId,
    chat,
    other,
    startedFromSlack,
    waitingOnPost,
    waitingOnBoth,
    pendingPost,
    donePost,
    otherCard,
  };
}

describe('upgrading past the built-in Slack connection', () => {
  const state = migratedUpTo(DROP_SLACK_MIGRATION);

  it('drops the Slack tables, the mention marks and the post cards', async () => {
    const { db } = state;
    const seeded = await seedSlack(db);

    await runMigrations(db);

    for (const table of SLACK_TABLES) expect(await exists(db, table), table).toBe(false);
    const marks = await db.query<{ key: string }>('SELECT key FROM attention_marks');
    expect(marks.rows).toEqual([{ key: `approval:${seeded.otherCard}` }]);
    const cards = await db.query<{ id: string }>('SELECT id FROM approvals');
    expect(cards.rows).toEqual([{ id: seeded.otherCard }]);
  });

  it('stops a turn that waited only on a post card and keeps one that waits on another', async () => {
    const { db } = state;
    const seeded = await seedSlack(db);

    await runMigrations(db);

    expect((await getRun(db, seeded.waitingOnPost))?.status).toBe('cancelled');
    expect((await getRun(db, seeded.waitingOnBoth))?.status).toBe('awaiting_approval');
  });

  it('still reads a chat whose turn was started from Slack', async () => {
    const { db } = state;
    const seeded = await seedSlack(db);

    await runMigrations(db);

    const source = await db.query<{ source: string }>('SELECT source FROM runs WHERE id = $1', [
      seeded.startedFromSlack,
    ]);
    expect(source.rows[0]?.source).toBe('slack');
    const detail = await getConversationDetail(db, seeded.chat);
    expect(conversationDetailSchema.safeParse(detail).success).toBe(true);
    await expect(listAttentionItems(db, seeded.workspaceId, null)).resolves.toBeInstanceOf(Array);
  });
});
