import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Teammate } from '@spark-outpost/contracts';
import { aboutMeForAskSpark, captureFromChatTurn } from '../src/about-me/capture.ts';
import { listLines } from '../src/about-me/store.ts';
import { consumesMemoryCommand } from '../src/memory/chat-command.ts';
import { undoMemoryCommand } from '../src/memory/command.ts';
import { sparkMemoryView } from '../src/memory/spark-lines.ts';
import { getConversationDetail } from '../src/persistence/conversations.ts';
import { createTeammate } from '../src/persistence/teammates.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';
import { openChat, sendMessage } from './turn-support.ts';

let t: TestDb;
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
    instructions: '',
    projectIds: [],
  });
}

beforeEach(async () => {
  t = await createTestDb();
  await connectCliProvider(t, 'claude');
  await t.db.query(
    `INSERT INTO profiles (workspace_id, display_name, default_provider, onboarding_completed_at,
       assistant_name)
     VALUES ($1, 'Test User', 'claude', now(), 'Nova')`,
    [t.workspaceId],
  );
  juniper = await spark('Juniper');
  atlas = await spark('Atlas');
});

afterEach(async () => {
  await t.cleanup();
});

async function turn(text: string): Promise<{ chat: string; runId: string }> {
  const chat = await openChat(t);
  return { chat, runId: await sendMessage(t, chat, text) };
}

const capture = (runId: string) => captureFromChatTurn(t.db, t.workspaceId, runId);

async function remembered(sparkId: string): Promise<string[]> {
  return (await sparkMemoryView(t.db, t.workspaceId, sparkId)).lines.map((line) => line.text);
}

async function aboutMe(): Promise<string[]> {
  return (await listLines(t.db, t.workspaceId)).map((line) => line.text);
}

async function nothingSaved(): Promise<void> {
  expect(await remembered(juniper.id)).toEqual([]);
  expect(await remembered(atlas.id)).toEqual([]);
  expect(await aboutMe()).toEqual([]);
}

describe('a named remember command typed in a chat', () => {
  it('saves the line for that Spark and never also for About me', async () => {
    const { chat, runId } = await turn('Juniper, remember we ship on Thursdays.');

    expect(await capture(runId)).toBeNull();

    const view = await sparkMemoryView(t.db, t.workspaceId, juniper.id);
    expect(view.lines).toMatchObject([
      { text: 'we ship on Thursdays', source: 'chat', conversationId: chat },
    ]);
    expect(await aboutMe()).toEqual([]);
    expect(await remembered(atlas.id)).toEqual([]);
  });

  it('shows the chat where the line went, and lets it be undone', async () => {
    const { chat, runId } = await turn('@Juniper remember we ship on Thursdays');
    await capture(runId);

    const detail = await getConversationDetail(t.db, chat);
    expect(detail?.memoryNotes).toMatchObject([
      {
        runId,
        outcome: 'added',
        target: { kind: 'spark', sparkId: juniper.id, name: 'Juniper' },
        undone: false,
      },
    ]);
    expect(detail?.aboutMeNotes).toBeUndefined();
    expect(JSON.stringify(detail?.memoryNotes)).not.toContain('Thursdays');

    const note = detail!.memoryNotes![0]!;
    expect(note.undoUntil).not.toBeNull();
    await undoMemoryCommand(t.db, t.workspaceId, note.operationId);
    expect(await remembered(juniper.id)).toEqual([]);
    const after = await getConversationDetail(t.db, chat);
    expect(after?.memoryNotes).toMatchObject([{ undone: true, undoUntil: null }]);
  });

  it('saves once when the turn’s capture runs again', async () => {
    const { chat, runId } = await turn('Juniper, remember we ship on Thursdays');
    await capture(runId);
    await capture(runId);

    expect(await remembered(juniper.id)).toEqual(['we ship on Thursdays']);
    expect((await getConversationDetail(t.db, chat))?.memoryNotes).toHaveLength(1);
  });

  it('sends the assistant’s own name to About me, with its note in the chat', async () => {
    const { chat, runId } = await turn('Nova, remember I prefer short answers');

    expect(await capture(runId)).toBeNull();

    expect(await aboutMe()).toEqual(['I prefer short answers']);
    expect(await remembered(juniper.id)).toEqual([]);
    expect((await getConversationDetail(t.db, chat))?.memoryNotes).toMatchObject([
      { outcome: 'added', target: { kind: 'about_me' } },
    ]);
  });

  it('keeps today’s About me capture for a message that names no one', async () => {
    const { runId } = await turn('Remember I prefer short answers');

    expect(await capture(runId)).toMatchObject({ outcome: 'added' });
    expect(await aboutMe()).toEqual(['I prefer short answers']);
    expect(await remembered(juniper.id)).toEqual([]);
  });

  it.each([
    'Junipr, remember we ship on Thursdays',
    '@Junipr remember we ship on Thursdays',
    'Juniper and Atlas, remember we ship on Thursdays',
    '@Juniper @Atlas remember we ship on Thursdays',
    'Juniper, remember we ship on Thursdays and deploy',
    'Juniper, remember that replies end with ZEBRA-2 and also list the files',
    'Juniper, remember we ship on Thursdays, then draft the notes',
    'Juniper, remember we ship on Thursdays\nand on Fridays',
    'Juniper, remember what happened yesterday?',
    'Juniper, remember to run the tests',
  ])('saves nothing anywhere for %j', async (text) => {
    const { runId } = await turn(text);
    expect(await capture(runId)).toBeNull();
    await nothingSaved();
  });

  it.each(['chat', 'assistant', 'workflow', 'ticket', 'slack', 'pr_follow_up', 'spark_rule'])(
    'saves nothing from a turn the user did not type (%s)',
    async (source) => {
      const { runId } = await turn('Juniper, remember we ship on Thursdays');
      await t.db.query('UPDATE runs SET source = $2 WHERE id = $1', [runId, source]);

      expect(await capture(runId)).toBeNull();
      expect(await consumesMemoryCommand(t.db, t.workspaceId, runId)).toBe(false);
      await nothingSaved();
    },
  );

  it('saves a spoken command the user sent themselves', async () => {
    const { runId } = await turn('Juniper, remember we ship on Thursdays');
    await t.db.query(`UPDATE runs SET source = 'voice' WHERE id = $1`, [runId]);

    await capture(runId);
    expect(await remembered(juniper.id)).toEqual(['we ship on Thursdays']);
  });

  it('saves nothing from a paired device', async () => {
    const { runId } = await turn('Juniper, remember we ship on Thursdays');
    const device = randomUUID();
    await t.db.query(
      `INSERT INTO remote_devices (id, workspace_id, name, token_hash)
       VALUES ($1, $2, 'Phone', $3)`,
      [device, t.workspaceId, 'a'.repeat(64)],
    );
    await t.db.query('UPDATE runs SET remote_device_id = $2 WHERE id = $1', [runId, device]);

    expect(await capture(runId)).toBeNull();
    await nothingSaved();
  });

  it('saves nothing from a message with an attachment', async () => {
    const { runId } = await turn('Juniper, remember we ship on Thursdays');
    await t.db.query(
      `INSERT INTO attachments (id, workspace_id, message_id, name, media_type, kind, size, data)
       SELECT $2, $3, r.user_message_id, 'notes.txt', 'text/plain', 'text', 1, 'x'
       FROM runs r WHERE r.id = $1`,
      [runId, randomUUID(), t.workspaceId],
    );

    expect(await capture(runId)).toBeNull();
    await nothingSaved();
  });

  it('saves nothing from a hidden chat or a Terminal session', async () => {
    const crew = await turn('Juniper, remember we ship on Thursdays');
    await t.db.query(`UPDATE conversations SET kind = 'crew' WHERE id = $1`, [crew.chat]);
    expect(await capture(crew.runId)).toBeNull();
    const terminal = await turn('Juniper, remember we ship on Thursdays');
    await t.db.query(`UPDATE conversations SET session_type = 'terminal' WHERE id = $1`, [
      terminal.chat,
    ]);
    expect(await capture(terminal.runId)).toBeNull();
    await nothingSaved();
  });

  it('tells the @mention step that a trusted command is consumed, and no other message', async () => {
    const command = await turn('@Juniper remember we ship on Thursdays');
    const job = await turn('@Juniper review what I asked you to remember last week');
    const two = await turn('@Juniper @Atlas remember tabs');

    expect(await consumesMemoryCommand(t.db, t.workspaceId, command.runId)).toBe(true);
    expect(await consumesMemoryCommand(t.db, t.workspaceId, job.runId)).toBe(false);
    expect(await consumesMemoryCommand(t.db, t.workspaceId, two.runId)).toBe(false);
  });
});

describe('a named remember command in Ask Spark’s chat', () => {
  async function asked(text: string): Promise<string> {
    const { chat, runId } = await turn(text);
    await t.db.query('UPDATE profiles SET assistant_conversation_id = $2 WHERE workspace_id = $1', [
      t.workspaceId,
      chat,
    ]);
    return runId;
  }

  it('saves for the named Spark and keeps the line out of Ask Spark’s note', async () => {
    const runId = await asked('Juniper, remember the phrase quince-zanzibar');

    const note = await aboutMeForAskSpark(t.db, t.workspaceId, runId);

    expect(await remembered(juniper.id)).toEqual(['the phrase quince-zanzibar']);
    expect(await aboutMe()).toEqual([]);
    expect(note).toBeNull();
  });

  it('saves the assistant’s own name to About me', async () => {
    const runId = await asked('Nova, remember I prefer short answers');

    const note = await aboutMeForAskSpark(t.db, t.workspaceId, runId);

    expect(await aboutMe()).toEqual(['I prefer short answers']);
    expect(note).toContain('I prefer short answers');
  });

  it('saves nothing for an unknown name', async () => {
    const runId = await asked('Junipr, remember we ship on Thursdays');
    await aboutMeForAskSpark(t.db, t.workspaceId, runId);
    await nothingSaved();
  });
});
