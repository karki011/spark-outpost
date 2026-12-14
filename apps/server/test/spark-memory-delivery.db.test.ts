import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BuilderChat, Teammate } from '@spark-outpost/contracts';
import { sessionPromptHash } from '../src/agents/acp/session-prompt.ts';
import { TEAMMATE_BRIEF_HEADER, sparkInstructions } from '../src/agents/acp/spark-instructions.ts';
import { applyMemoryCommand, undoMemoryCommand } from '../src/memory/command.ts';
import type { MemoryDelivery } from '../src/memory/delivery.ts';
import { SPARK_MEMORY_HEADING } from '../src/memory/prompt.ts';
import { openCampConversation } from '../src/persistence/camp-conversations.ts';
import { setCampLeader } from '../src/persistence/camp-leader.ts';
import { createConversation } from '../src/persistence/conversations.ts';
import { linkChat } from '../src/persistence/teammate-chats.ts';
import { createTeammate, deleteTeammate } from '../src/persistence/teammates.ts';
import { createProject } from '../src/projects/projects.ts';
import { chatPrompt } from '../src/workflow/chat-prompt.ts';
import { chatPromptFacts } from '../src/workflow/chat-turn-prompt.ts';
import type { RunInput } from '../src/workflow/run-input.ts';
import { sparkSession } from '../src/workflow/turn-facts.ts';
import { createTestApp, localClient } from './app-support.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';
import { startTurnWorker } from './turn-worker.ts';
import { driveToEnd, gitRepo, openChat, removeRepo, sendMessage } from './turn-support.ts';

const PHRASE = 'lead reviews with the quince-zanzibar finding';

let t: TestDb;
let root: string;
let juniper: Teammate;
let atlas: Teammate;

function spark(name: string) {
  return createTeammate(t.db, t.workspaceId, {
    name,
    role: '',
    provider: null,
    model: null,
    effort: null,
    agentMode: null,
    level: null,
    instructions: `Standing rule of ${name}.`,
    projectIds: [],
  });
}

function teach(target: Teammate, text: string, operationId = randomUUID()) {
  return applyMemoryCommand(t.db, t.workspaceId, {
    operationId,
    target: { kind: 'spark', sparkId: target.id, expectedName: target.name },
    text,
    origin: { conversationId: null },
  });
}

beforeEach(async () => {
  t = await createTestDb();
  root = await gitRepo();
  await connectCliProvider(t, 'claude');
  await t.db.query(
    `INSERT INTO profiles (workspace_id, display_name, default_provider, onboarding_completed_at)
     VALUES ($1, 'Test User', 'claude', now())`,
    [t.workspaceId],
  );
  juniper = await spark('Juniper');
  atlas = await spark('Atlas');
  await teach(juniper, PHRASE);
});

afterEach(async () => {
  await t.cleanup();
  await removeRepo(root);
});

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

async function instructions(input: RunInput): Promise<string> {
  return sparkInstructions(await sparkSession(t.db, input), true, true);
}

async function linkedChat(to: Teammate | null): Promise<string> {
  const id = randomUUID();
  if (!to) return (await createConversation(t.db, t.workspaceId, id)).id;
  await linkChat(t.db, t.workspaceId, id, to.id);
  return id;
}

async function sparkRun(to: Teammate): Promise<RunInput> {
  const chat = await openChat(t);
  const parent = await sendMessage(t, chat, `@${to.name} look at this`);
  const child = randomUUID();
  await t.db.query(
    `INSERT INTO runs (id, conversation_id, user_message_id, provider, status, mode, level,
       parent_run_id, role, step_index, attempt, route)
     SELECT $1, p.conversation_id, p.user_message_id, p.provider, 'queued', 'ask', p.level, p.id,
       'spark', 0, 1, $3::jsonb
     FROM runs p WHERE p.id = $2`,
    [child, parent, JSON.stringify({ spark: { id: to.id } })],
  );
  return chatInput(chat, {
    parentRunId: parent,
    role: 'spark',
    identity: { threadId: chat, runId: child },
  } as Partial<RunInput>);
}

it('records only counts and scope at handoff, even after resuming a chat', async () => {
  const chat = await linkedChat(juniper);
  const plain = await linkedChat(null);
  const worker = startTurnWorker(t, { sessions: root });
  async function run(chatId: string, resumed = false) {
    const runId = await sendMessage(t, chatId, 'Summarize the plan');
    const { run } = await driveToEnd(t, chatId, runId);
    expect(run.status).toBe('succeeded');
    if (resumed) {
      const { rows } = await t.db.query(
        "SELECT body->>'event' AS event FROM provider_session_events WHERE run_id=$1",
        [runId],
      );
      expect(rows).toContainEqual({ event: 'resume' });
    }
    const { rows } = await t.db.query<{
      acting_teammate_id: string | null;
      memory_delivery: MemoryDelivery;
    }>('SELECT acting_teammate_id, memory_delivery FROM runs WHERE id=$1', [runId]);
    return rows[0]!;
  }
  try {
    const empty = {
      aboutMe: 0,
      spark: 0,
      camp: 0,
      learned: 0,
      chars: 0,
      campKinds: [],
      projectId: null,
    };
    expect(await run(plain)).toEqual({ acting_teammate_id: null, memory_delivery: empty });
    await applyMemoryCommand(t.db, t.workspaceId, {
      operationId: randomUUID(),
      target: { kind: 'about_me' },
      text: 'Keep replies short',
      origin: { conversationId: null },
    });
    const first = await run(chat);
    expect(first).toEqual({
      acting_teammate_id: juniper.id,
      memory_delivery: { ...empty, aboutMe: 1, spark: 1, chars: expect.any(Number) },
    });
    expect(first.memory_delivery.chars).toBeGreaterThan(PHRASE.length);
    expect(await run(chat, true)).toEqual(first);
  } finally {
    await worker.stop();
  }
});

describe('who is sent what a Spark remembers', () => {
  it('sends the lines to a chat linked to that Spark, outside its instructions and skills', async () => {
    const text = await instructions(chatInput(await linkedChat(juniper)));

    expect(text).toContain(`${SPARK_MEMORY_HEADING} (Juniper)`);
    expect(text).toContain(`- ${PHRASE}`);
    const brief = text.indexOf(TEAMMATE_BRIEF_HEADER);
    const memory = text.indexOf(SPARK_MEMORY_HEADING);
    expect(brief).toBeGreaterThan(-1);
    expect(text.indexOf('Standing rule of Juniper.')).toBeGreaterThan(brief);
    expect(memory).toBeGreaterThan(text.indexOf('Standing rule of Juniper.'));
    expect(text.slice(brief, memory)).not.toContain(PHRASE);
  });

  it('sends the lines to a run that Spark does as a step, a job or a handoff', async () => {
    expect(await instructions(await sparkRun(juniper))).toContain(`- ${PHRASE}`);
    expect(await instructions(await sparkRun(atlas))).not.toContain(PHRASE);
  });

  it('sends nothing to another Spark, a chat with no Spark or the assistant', async () => {
    const plain = await linkedChat(null);
    const theirs = await linkedChat(juniper);

    for (const input of [
      chatInput(await linkedChat(atlas)),
      chatInput(plain),
      chatInput(theirs, { assistant: true }),
      chatInput(theirs, { parentRunId: randomUUID(), role: 'critic' }),
    ]) {
      const session = await sparkSession(t.db, input);
      expect(session.sparkMemory).toBeNull();
      const text = sparkInstructions(session, true, true);
      expect(text).not.toContain(PHRASE);
      expect(text).not.toContain(SPARK_MEMORY_HEADING);
    }
  });

  it('sends nothing to the builder chat that edits that Spark', async () => {
    const client = localClient(createTestApp(t, { fixedRunProvider: null }));
    const created = await client
      .send('post', '/api/crew/builder', { id: randomUUID(), sparkId: juniper.id })
      .expect(201);
    const builder = (created.body as BuilderChat).conversationId;
    const input = chatInput(builder);

    const facts = await chatPromptFacts(t.db, input);
    expect(facts.builderChat).toEqual({ spark: { id: juniper.id, name: 'Juniper' } });
    expect(chatPrompt(facts)).not.toContain(PHRASE);
    expect(await instructions(input)).not.toContain(PHRASE);
  });

  it('follows the camp’s leader, and starts a clean session when the leader changes', async () => {
    const projectId = (await createProject(t.db, t.workspaceId, root)).project.id;
    const camp = await openCampConversation(t.db, t.workspaceId, projectId);
    const sessionId = randomUUID();
    await t.db.query(
      `INSERT INTO provider_sessions
         (id, conversation_id, provider, agent_key, session_id, cwd, settings_hash)
       VALUES ($1, $2, 'claude', 'chat:claude', $3, '/work', 'h')`,
      [randomUUID(), camp, sessionId],
    );
    const closedFor = async () =>
      (
        await t.db.query<{ reason: string | null }>(
          'SELECT close_reason AS reason FROM provider_sessions WHERE session_id = $1',
          [sessionId],
        )
      ).rows[0]!.reason;

    expect(await instructions(chatInput(camp))).not.toContain(PHRASE);
    await setCampLeader(t.db, t.workspaceId, projectId, juniper.id);
    expect(await closedFor()).toBeNull();
    expect(await instructions(chatInput(camp))).toContain(`- ${PHRASE}`);

    await setCampLeader(t.db, t.workspaceId, projectId, atlas.id);

    const led = await instructions(chatInput(camp));
    expect(led).toContain('Standing rule of Atlas.');
    expect(led).not.toContain(PHRASE);
    expect(await closedFor()).toBe('its Spark changed');
  });

  it('starts a clean session for a chat whose Spark is deleted', async () => {
    const chat = await linkedChat(juniper);
    const sessionId = randomUUID();
    await t.db.query(
      `INSERT INTO provider_sessions
         (id, conversation_id, provider, agent_key, session_id, cwd, settings_hash)
       VALUES ($1, $2, 'claude', 'chat:claude', $3, '/work', 'h')`,
      [randomUUID(), chat, sessionId],
    );

    await deleteTeammate(t.db, t.workspaceId, juniper.id);

    const { rows } = await t.db.query<{ reason: string | null }>(
      'SELECT close_reason AS reason FROM provider_sessions WHERE session_id = $1',
      [sessionId],
    );
    expect(rows[0]!.reason).toBe('its Spark changed');
    expect(await instructions(chatInput(chat))).not.toContain(PHRASE);
  });
});

describe('the block a Spark is sent', () => {
  const hashFor = async (chat: string) => sessionPromptHash(await instructions(chatInput(chat)));

  it('changes the instructions once per real change and never for a refused save', async () => {
    const chat = await linkedChat(juniper);
    const start = await hashFor(chat);

    await teach(juniper, PHRASE.toUpperCase());
    await teach(juniper, 'a'.repeat(201));
    await teach(juniper, 'key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG');
    await teach(atlas, 'something for Atlas');
    expect(await hashFor(chat)).toBe(start);

    const operationId = randomUUID();
    await teach(juniper, 'answer in British English', operationId);
    const added = await hashFor(chat);
    expect(added).not.toBe(start);
    await teach(juniper, 'answer in British English', operationId);
    expect(await hashFor(chat)).toBe(added);

    await undoMemoryCommand(t.db, t.workspaceId, operationId);
    expect(await hashFor(chat)).toBe(start);
  });

  it('is gone with the last line', async () => {
    const chat = await linkedChat(juniper);
    await t.db.query('DELETE FROM teammate_memory_lines WHERE teammate_id = $1', [juniper.id]);

    const text = await instructions(chatInput(chat));
    expect(text).not.toContain(SPARK_MEMORY_HEADING);
    expect(text).toContain('Standing rule of Juniper.');
  });

  it('keeps a stored line that looks like a secret out of what is sent', async () => {
    const secret = 'token ghp_abcdefghijklmnopqrstuvwxyz0123456789';
    await t.db.query(
      `INSERT INTO teammate_memory_lines
         (id, workspace_id, teammate_id, body, body_key, source, position)
       VALUES ($1, $2, $3, $4, $4, 'user', 9)`,
      [randomUUID(), t.workspaceId, juniper.id, secret],
    );

    const text = await instructions(chatInput(await linkedChat(juniper)));
    expect(text).toContain(`- ${PHRASE}`);
    expect(text).not.toContain('ghp_');
  });

  it('lists lines in their saved order with no ids or dates', async () => {
    await teach(juniper, 'second line');
    await teach(juniper, 'third line');

    const text = await instructions(chatInput(await linkedChat(juniper)));
    const block = text.slice(text.indexOf(SPARK_MEMORY_HEADING));
    expect(block.split('\n').slice(2)).toEqual([`- ${PHRASE}`, '- second line', '- third line']);
    expect(block).not.toMatch(/\d{4}-\d{2}-\d{2}|[0-9a-f]{8}-[0-9a-f]{4}/);
  });
});
