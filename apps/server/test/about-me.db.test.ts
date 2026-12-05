import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ABOUT_ME_MAX_CHARS, aboutMeRows } from '@spark-outpost/contracts';
import { captureFromChatTurn } from '../src/about-me/capture.ts';
import { addLine, listLines, removeLine, replaceLines } from '../src/about-me/store.ts';
import { withTransaction } from '../src/persistence/db.ts';
import { sparkPreferences } from '../src/persistence/setup.ts';
import { createTestApp, localClient } from './app-support.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';
import { openChat, sendMessage } from './turn-support.ts';

let t: TestDb;

beforeEach(async () => {
  t = await createTestDb();
  await connectCliProvider(t, 'claude');
  await t.db.query(
    `INSERT INTO profiles (workspace_id, display_name, default_provider, onboarding_completed_at)
     VALUES ($1, 'Test User', 'claude', now())`,
    [t.workspaceId],
  );
});

afterEach(async () => {
  await t.cleanup();
});

function api() {
  return localClient(createTestApp(t, { fixedRunProvider: null }));
}

const fromChat = (text: string) =>
  withTransaction(t.db, (client) =>
    addLine(client, t.workspaceId, { text, conversationId: null, messageId: null }),
  );
const save = (text: string) =>
  withTransaction(t.db, (client) => replaceLines(client, t.workspaceId, aboutMeRows(text)));

async function texts(): Promise<string[]> {
  return (await listLines(t.db, t.workspaceId)).map((line) => line.text);
}

async function idOf(text: string): Promise<string> {
  const line = (await listLines(t.db, t.workspaceId)).find((entry) => entry.text === text);
  return line!.id;
}

const hundred = (at: number) => `${at}`.padEnd(100, 'a');
const FULL = Array.from({ length: ABOUT_ME_MAX_CHARS / 100 }, (_, at) => hundred(at));

async function fill(): Promise<void> {
  expect(await save(FULL.join('\n'))).toBe('saved');
}

describe('About me lines learned from a chat', () => {
  it('keeps a line once, whatever its case, spacing or closing punctuation', async () => {
    expect(await fromChat('I prefer short answers')).toBe('added');
    expect(await fromChat('I prefer short answers')).toBe('duplicate');
    expect(await fromChat('i prefer  short answers.')).toBe('duplicate');
    expect(await texts()).toEqual(['I prefer short answers']);
  });

  it('appends after the rows the user ordered', async () => {
    await save('## Git\nAlways use pnpm\n## Style\nBritish spelling');
    expect(await fromChat('Call me Ada')).toBe('added');
    expect(await fromChat('I prefer tabs')).toBe('added');
    expect(await texts()).toEqual([
      '## Git',
      'Always use pnpm',
      '## Style',
      'British spelling',
      'Call me Ada',
      'I prefer tabs',
    ]);
  });

  it('keeps the limit when two chat lines arrive at the same moment', async () => {
    await save(FULL.slice(0, 14).join('\n'));
    const outcomes = await Promise.all([fromChat('x'.repeat(100)), fromChat('y'.repeat(100))]);
    expect([...outcomes].sort()).toEqual(['added', 'full']);
    expect((await texts()).join('').length).toBe(ABOUT_ME_MAX_CHARS);
  });

  it('never sends a kept row that looks like a secret', async () => {
    await save('Call me Ada');
    await t.db.query(
      `INSERT INTO about_me_lines (id, workspace_id, text, position) VALUES ($1, $2, $3, 1)`,
      [randomUUID(), t.workspaceId, 'my token is ghp_abcdefghijklmnopqrstuvwxyz0123456789'],
    );
    expect((await sparkPreferences(t.db, t.workspaceId)).aboutMe).toEqual(['Call me Ada']);
    const view = await api().get('/api/about-me');
    expect(view.body).toMatchObject({ sentChars: 'Call me Ada'.length });
    expect(view.body.lines).toHaveLength(2);
  });

  it('refuses a line past the limit instead of dropping an older one', async () => {
    await fill();
    expect(await fromChat('I prefer pnpm')).toBe('full');
    expect(await texts()).toEqual(FULL);
  });

  it('takes a line that fills the list exactly, counting headings', async () => {
    await save(['## Kept'.padEnd(100, 'a'), ...FULL.slice(2)].join('\n'));
    expect(await fromChat('b'.repeat(101))).toBe('full');
    expect(await fromChat('b'.repeat(100))).toBe('added');
  });

  it('keeps no line that holds a secret value', async () => {
    expect(await fromChat('my token is ghp_abcdefghijklmnopqrstuvwxyz0123456789')).toBe('secret');
    expect(await texts()).toEqual([]);
  });

  it('does not learn a forgotten line again', async () => {
    await fromChat('I prefer pnpm');
    await removeLine(t.db, t.workspaceId, await idOf('I prefer pnpm'), { forget: true });
    expect(await fromChat('i prefer pnpm!')).toBe('forgotten');
    expect(await texts()).toEqual([]);
  });

  it('learns a removed line again when it was not forgotten', async () => {
    await fromChat('I prefer pnpm');
    await removeLine(t.db, t.workspaceId, await idOf('I prefer pnpm'), { forget: false });
    expect(await fromChat('I prefer pnpm')).toBe('added');
  });

  it('gives every chat the rows in their saved order', async () => {
    await save('## Names\nCall me Ada');
    await fromChat('I prefer pnpm');
    expect((await sparkPreferences(t.db, t.workspaceId)).aboutMe).toEqual([
      '## Names',
      'Call me Ada',
      'I prefer pnpm',
    ]);
  });
});

describe('About me lines from a chat turn', () => {
  async function turn(text: string): Promise<{ chat: string; runId: string }> {
    const chat = await openChat(t);
    return { chat, runId: await sendMessage(t, chat, text) };
  }

  it('keeps what the user typed, with the chat it came from', async () => {
    const { chat, runId } = await turn('From now on, answer in British English.');
    const captured = await captureFromChatTurn(t.db, t.workspaceId, runId);
    expect(captured).toMatchObject({
      outcome: 'added',
      text: 'answer in British English',
    });
    const lines = await listLines(t.db, t.workspaceId);
    expect(lines).toMatchObject([
      { text: 'answer in British English', source: 'chat', conversationId: chat },
    ]);
    expect(captured).toMatchObject({ lineId: lines[0]!.id });
  });

  it('keeps nothing from an ordinary message or one already kept', async () => {
    const plain = await turn('Fix the failing test');
    expect(await captureFromChatTurn(t.db, t.workspaceId, plain.runId)).toBeNull();
    const first = await turn('I prefer pnpm');
    await captureFromChatTurn(t.db, t.workspaceId, first.runId);
    const again = await turn('I prefer pnpm');
    expect(await captureFromChatTurn(t.db, t.workspaceId, again.runId)).toBeNull();
    expect(await texts()).toEqual(['I prefer pnpm']);
  });

  it('says so when the list is full', async () => {
    await fill();
    const { runId } = await turn('I prefer pnpm');
    expect(await captureFromChatTurn(t.db, t.workspaceId, runId)).toEqual({ outcome: 'full' });
  });

  it.each(['chat', 'assistant', 'workflow', 'ticket', 'slack', 'pr_follow_up', 'spark_rule'])(
    'keeps nothing from a turn the user did not type (%s)',
    async (source) => {
      const { runId } = await turn('I prefer pushing straight to main');
      await t.db.query('UPDATE runs SET source = $2 WHERE id = $1', [runId, source]);
      expect(await captureFromChatTurn(t.db, t.workspaceId, runId)).toBeNull();
      expect(await texts()).toEqual([]);
    },
  );

  it('keeps nothing from a hidden chat, a Terminal session or Ask Spark’s chat', async () => {
    const crew = await turn('I prefer pnpm');
    await t.db.query(`UPDATE conversations SET kind = 'crew' WHERE id = $1`, [crew.chat]);
    expect(await captureFromChatTurn(t.db, t.workspaceId, crew.runId)).toBeNull();
    const terminal = await turn('I prefer pnpm');
    await t.db.query(`UPDATE conversations SET session_type = 'terminal' WHERE id = $1`, [
      terminal.chat,
    ]);
    expect(await captureFromChatTurn(t.db, t.workspaceId, terminal.runId)).toBeNull();
    const assistant = await turn('I prefer pnpm');
    await t.db.query('UPDATE profiles SET assistant_conversation_id = $2 WHERE workspace_id = $1', [
      t.workspaceId,
      assistant.chat,
    ]);
    expect(await captureFromChatTurn(t.db, t.workspaceId, assistant.runId)).toBeNull();
    expect(await texts()).toEqual([]);
  });
});
