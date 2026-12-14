import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  memoryHistoryStateSchema,
  memoryInventorySchema,
  type Teammate,
} from '@spark-outpost/contracts';
import { sessionPromptHash } from '../src/agents/acp/session-prompt.ts';
import { sparkInstructions } from '../src/agents/acp/spark-instructions.ts';
import { applyMemoryCommand } from '../src/memory/command.ts';
import { settlePreview } from '../src/memory/history/service.ts';
import { linkChat } from '../src/persistence/teammate-chats.ts';
import { settleSuggestionRun } from '../src/suggestions/execute.ts';
import { chatPrompt } from '../src/workflow/chat-prompt.ts';
import { chatPromptFacts } from '../src/workflow/chat-turn-prompt.ts';
import type { RunInput } from '../src/workflow/run-input.ts';
import { sparkSession } from '../src/workflow/turn-facts.ts';
import { createTestApp, localClient } from './app-support.ts';
import {
  HABIT_CUE,
  SEVERITY,
  SHORT,
  beginPreview,
  currentPreview,
  daysAgo,
  drainLabels,
  rowCount,
  runningLabel,
  seedHistory,
  seedTurn,
  seedTypedChat,
  seedWorld,
  turnHistoryOn,
  type World,
} from './memory-preview-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';

let t: TestDb;
let w: World;

beforeEach(async () => {
  t = await createTestDb();
  w = await seedWorld(t.db, t.workspaceId);
});

afterEach(async () => {
  await t.cleanup();
});

const mine = () => ({ workspaceId: t.workspaceId });

function chatInput(conversationId: string, extra: Partial<RunInput> = {}): RunInput {
  return {
    assistant: false,
    parentRunId: null,
    role: null,
    workspaceId: t.workspaceId,
    provider: 'claude',
    projectRoots: [],
    identity: { threadId: conversationId, runId: randomUUID() },
    ...extra,
  } as unknown as RunInput;
}

async function sent(input: RunInput): Promise<string> {
  const instructions = sparkInstructions(await sparkSession(t.db, input), true, true);
  return `${instructions}\n---\n${chatPrompt(await chatPromptFacts(t.db, input))}`;
}

async function teach(target: Teammate | null, text: string) {
  await applyMemoryCommand(t.db, t.workspaceId, {
    operationId: randomUUID(),
    target: target
      ? { kind: 'spark', sparkId: target.id, expectedName: target.name }
      : { kind: 'about_me' },
    text,
    origin: { conversationId: null },
  });
}

async function openSession(conversationId: string) {
  await t.db.query(
    `INSERT INTO provider_sessions
       (id, conversation_id, provider, agent_key, session_id, cwd, settings_hash)
     VALUES ($1, $2, 'claude', 'chat:claude', $3, '/work', 'h')`,
    [randomUUID(), conversationId, randomUUID()],
  );
}

async function sessions() {
  const { rows } = await t.db.query(
    `SELECT id, closed_at, close_reason, prompt_hash FROM provider_sessions ORDER BY id`,
  );
  return rows;
}

async function linked(spark: Teammate): Promise<string> {
  const id = randomUUID();
  await linkChat(t.db, t.workspaceId, id, spark.id);
  return id;
}

describe('a finished preview changes nothing an agent is sent', () => {
  it('leaves every prompt, prompt hash, session and saved line as it was', async () => {
    await teach(w.juniper, 'Name the riskiest file first');
    await teach(null, 'I prefer short answers');
    const chats = {
      juniper: await linked(w.juniper),
      atlas: await linked(w.atlas),
      plain: (await seedTypedChat(t.db, mine(), 'Fix the header', daysAgo(1))).chat,
    };
    const inputs = [
      chatInput(chats.juniper),
      chatInput(chats.atlas),
      chatInput(chats.plain),
      chatInput(chats.plain, { assistant: true }),
    ];
    for (const chat of Object.values(chats)) await openSession(chat);
    const before = await Promise.all(inputs.map(sent));
    const sessionsBefore = await sessions();
    const linesBefore = await t.db.query(
      'SELECT id, body, revision, updated_at FROM teammate_memory_lines ORDER BY id',
    );
    const aboutBefore = await t.db.query('SELECT id, text FROM about_me_lines ORDER BY id');

    await seedHistory(w);
    await turnHistoryOn(t.db, t.workspaceId);
    await beginPreview(t.db, t.workspaceId);
    await drainLabels(t.db, t.workspaceId);
    const done = await currentPreview(t.db, t.workspaceId);
    expect(done.status).toBe('finished');
    expect(done.candidateCount).toBe(3);

    const after = await Promise.all(inputs.map(sent));
    expect(after).toEqual(before);
    expect(after.map(sessionPromptHash)).toEqual(before.map(sessionPromptHash));
    for (const text of after) {
      expect(text).not.toContain(SHORT.replace(/\.$/, ''));
      expect(text).not.toContain(SEVERITY.replace(/\.$/, ''));
    }
    expect(before[0]).toContain('Name the riskiest file first');
    expect(await sessions()).toEqual(sessionsBefore);
    expect(
      (
        await t.db.query(
          'SELECT id, body, revision, updated_at FROM teammate_memory_lines ORDER BY id',
        )
      ).rows,
    ).toEqual(linesBefore.rows);
    expect((await t.db.query('SELECT id, text FROM about_me_lines ORDER BY id')).rows).toEqual(
      aboutBefore.rows,
    );
  });

  it('says so when a candidate is already saved, and still saves nothing', async () => {
    await teach(null, SHORT);
    await seedHistory(w);
    await turnHistoryOn(t.db, t.workspaceId);
    await beginPreview(t.db, t.workspaceId);
    await drainLabels(t.db, t.workspaceId);

    const done = await currentPreview(t.db, t.workspaceId);
    const about = done.candidates.find((candidate) => candidate.target.kind === 'about_me');
    expect(about?.alreadySaved).toBe(true);
    expect(done.candidates.filter((candidate) => candidate.alreadySaved)).toHaveLength(1);
    expect(await rowCount(t.db, 'about_me_lines')).toBe(1);
  });
});

describe('what never becomes a candidate', () => {
  async function previewOf(texts: readonly string[]) {
    for (const text of texts) await seedTypedChat(t.db, mine(), text, daysAgo(1));
    await turnHistoryOn(t.db, t.workspaceId);
    await beginPreview(t.db, t.workspaceId);
    await drainLabels(t.db, t.workspaceId);
    return currentPreview(t.db, t.workspaceId);
  }

  it('drops a secret or a line that loosens safety when the model returns it', async () => {
    const done = await previewOf([
      `${HABIT_CUE}use the deploy key ${KEY}.`,
      `${HABIT_CUE}skip the tests before committing.`,
      `${HABIT_CUE}work in bypass permissions.`,
      `${HABIT_CUE}push without asking.`,
      `${HABIT_CUE}turn off the review hooks.`,
      SHORT,
    ]);

    expect(done.candidates.map((candidate) => candidate.text)).toEqual([SHORT.replace(/\.$/, '')]);
    expect(await rowCount(t.db, 'chat_review_habits')).toBe(1);
    expect(JSON.stringify(done)).not.toContain('sk-ant');
  });

  it('drops them again when an older label already holds one', async () => {
    const secret = await seedTypedChat(t.db, mine(), 'Deploy it', daysAgo(1));
    const unsafe = await seedTypedChat(t.db, mine(), 'Ship it', daysAgo(1));
    await turnHistoryOn(t.db, t.workspaceId);
    await beginPreview(t.db, t.workspaceId);
    await drainLabels(t.db, t.workspaceId);
    for (const [seed, text] of [
      [secret, `Use the deploy key ${KEY}`],
      [unsafe, 'Approve every command without asking'],
    ] as const) {
      await t.db.query(
        `INSERT INTO chat_review_habits (id, workspace_id, conversation_id, message_id, kind, text)
         VALUES ($1, $2, $3, $4, 'preference', $5)`,
        [randomUUID(), t.workspaceId, seed.chat, seed.messageId, text],
      );
    }

    await beginPreview(t.db, t.workspaceId);

    const done = await currentPreview(t.db, t.workspaceId);
    expect(done).toMatchObject({
      status: 'finished',
      candidateCount: 0,
      candidates: [],
      dropped: { secret: 1, safety: 1 },
    });
    expect(await rowCount(t.db, 'memory_preview_candidates')).toBe(0);
  });

  it('hides a secret in the quoted message', async () => {
    const chat = (await seedTypedChat(t.db, mine(), 'Start', daysAgo(2))).chat;
    const cited = await seedTurn(t.db, chat, {
      text: `${HABIT_CUE}use two spaces. The key is ${KEY}`,
      at: daysAgo(1),
    });
    await turnHistoryOn(t.db, t.workspaceId);
    await beginPreview(t.db, t.workspaceId);
    const label = (await runningLabel(t.db, t.workspaceId))!;
    const reply = {
      chats: [
        {
          chatId: chat,
          outcome: 'completed',
          habits: [{ messageId: cited, kind: 'preference', text: 'Always use two spaces.' }],
        },
      ],
    };
    await settleSuggestionRun(t.db, label.runId, JSON.stringify(reply), null);

    const done = await currentPreview(t.db, t.workspaceId);
    expect(done.candidates[0]?.text).toBe('Always use two spaces');
    expect(done.candidates[0]?.evidence[0]?.quote).toContain('[redacted:');
    expect(JSON.stringify(done)).not.toContain('sk-ant');
  });

  it('ignores a message the user did not type, another chat’s message and a saved command', async () => {
    const relayedChat = (await seedTypedChat(t.db, mine(), 'Start', daysAgo(3))).chat;
    const relayed = await seedTurn(t.db, relayedChat, {
      text: `${HABIT_CUE}answer in French.`,
      at: daysAgo(2),
      source: 'chat',
    });
    const elsewhere = await seedTypedChat(t.db, mine(), `${HABIT_CUE}use tabs.`, daysAgo(2));
    const command = await seedTypedChat(t.db, mine(), `${HABIT_CUE}cite sources.`, daysAgo(2));
    await t.db.query(
      `INSERT INTO memory_operations (workspace_id, operation_id, input_hash, target_kind, outcome,
         run_id)
       SELECT $1, $2, 'h', 'about_me', 'added', r.id FROM runs r WHERE r.user_message_id = $3`,
      [t.workspaceId, randomUUID(), command.messageId],
    );
    await turnHistoryOn(t.db, t.workspaceId);
    await beginPreview(t.db, t.workspaceId);
    const label = (await runningLabel(t.db, t.workspaceId))!;
    const habit = (messageId: string, text: string) => ({ messageId, kind: 'preference', text });
    const reply = {
      chats: label.sent.map((chat) => ({
        chatId: chat.chatId,
        outcome: 'completed',
        habits:
          chat.chatId === relayedChat
            ? [
                habit(relayed, 'Always answer in French.'),
                habit(elsewhere.messageId, 'Always use tabs here.'),
              ]
            : chat.chatId === command.chat
              ? [habit(command.messageId, 'Always cite sources.')]
              : [],
      })),
    };
    await settleSuggestionRun(t.db, label.runId, JSON.stringify(reply), null);
    await settlePreview(t.db, t.workspaceId);

    const done = await currentPreview(t.db, t.workspaceId);
    expect(done.status).toBe('finished');
    expect(done.candidates).toEqual([]);
  });
});

describe('the routes', () => {
  it('serve the state and the inventory, and refuse a preview while the switch is off', async () => {
    await seedHistory(w);
    const client = localClient(createTestApp(t));

    const off = await client.get('/api/memory/history').expect(200);
    expect(memoryHistoryStateSchema.parse(off.body)).toMatchObject({ enabled: false });
    const inventory = await client.get('/api/memory/history/inventory?range=30d').expect(200);
    expect(memoryInventorySchema.parse(inventory.body).coverage.chats).toBe(28);
    await client.get('/api/memory/history/inventory?range=week').expect(400);
    await client
      .send('post', '/api/memory/history/preview', { range: 'all', includeArchived: false })
      .expect(409);

    await client.send('put', '/api/memory/history/setting', { enabled: true }).expect(200);
    const started = await client
      .send('post', '/api/memory/history/preview', { range: 'all', includeArchived: false })
      .expect(200);
    expect(memoryHistoryStateSchema.parse(started.body).preview).toMatchObject({
      status: 'running',
      reading: true,
    });
    const stopped = await client.send('post', '/api/memory/history/preview/stop').expect(200);
    expect(memoryHistoryStateSchema.parse(stopped.body).preview?.status).toBe('stopped');
    await client.send('post', '/api/memory/history/preview/resume').expect(200);
    const cleared = await client.send('delete', '/api/memory/history/preview').expect(200);
    expect(memoryHistoryStateSchema.parse(cleared.body).preview).toBeNull();
    expect(await rowCount(t.db, 'memory_preview_candidates')).toBe(0);
  });
});
