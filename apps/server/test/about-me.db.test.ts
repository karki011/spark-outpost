import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ABOUT_ME_MAX_CHARS, aboutMeViewSchema, type AboutMeView } from '@spark-outpost/contracts';
import { captureFromChatTurn } from '../src/about-me/capture.ts';
import { addLine, editLine, listLines, removeLine } from '../src/about-me/store.ts';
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
  addLine(t.db, t.workspaceId, { text, source: 'chat', conversationId: null, messageId: null });
const fromYou = (text: string) =>
  addLine(t.db, t.workspaceId, { text, source: 'you', conversationId: null, messageId: null });

async function texts(): Promise<string[]> {
  return (await listLines(t.db, t.workspaceId)).map((line) => line.text);
}

async function idOf(text: string): Promise<string> {
  const line = (await listLines(t.db, t.workspaceId)).find((entry) => entry.text === text);
  return line!.id;
}

async function fill(): Promise<void> {
  for (let at = 0; at < ABOUT_ME_MAX_CHARS / 100; at += 1) {
    expect(await fromYou(`${at}`.padEnd(100, 'a'))).toBe('added');
  }
}

describe('the About me list', () => {
  it('keeps a line once, whatever its case, spacing or closing punctuation', async () => {
    expect(await fromChat('I prefer short answers')).toBe('added');
    expect(await fromChat('I prefer short answers')).toBe('duplicate');
    expect(await fromYou('i prefer  short answers.')).toBe('duplicate');
    expect(await texts()).toEqual(['I prefer short answers']);
  });

  it('keeps the limit when two lines are saved at the same moment', async () => {
    for (let at = 0; at < 14; at += 1) await fromYou(`${at}`.padEnd(100, 'a'));
    const save = (text: string) =>
      withTransaction(t.db, (client) =>
        addLine(client, t.workspaceId, {
          text,
          source: 'you',
          conversationId: null,
          messageId: null,
        }),
      );
    const outcomes = await Promise.all([save('x'.repeat(100)), save('y'.repeat(100))]);
    expect([...outcomes].sort()).toEqual(['added', 'full']);
    expect((await texts()).join('').length).toBe(ABOUT_ME_MAX_CHARS);
  });

  it('never sends a kept line that looks like a secret', async () => {
    await fromYou('Call me Ada');
    await t.db.query(`INSERT INTO about_me_lines (id, workspace_id, text) VALUES ($1, $2, $3)`, [
      randomUUID(),
      t.workspaceId,
      'my token is ghp_abcdefghijklmnopqrstuvwxyz0123456789',
    ]);
    expect((await sparkPreferences(t.db, t.workspaceId)).aboutMe).toEqual(['Call me Ada']);
    const view = await api().send('get', '/api/about-me');
    expect(view.body).toMatchObject({ sentChars: 'Call me Ada'.length });
    expect(view.body.lines).toHaveLength(2);
  });

  it('refuses a line past the limit instead of dropping an older one', async () => {
    await fill();
    const before = await texts();
    expect(await fromChat('I prefer pnpm')).toBe('full');
    expect(await fromYou('I prefer pnpm')).toBe('full');
    expect(await texts()).toEqual(before);
  });

  it('takes a line that fills the list exactly', async () => {
    await fill();
    await removeLine(t.db, t.workspaceId, await idOf('0'.padEnd(100, 'a')), { forget: false });
    expect(await fromYou('b'.repeat(101))).toBe('full');
    expect(await fromYou('b'.repeat(100))).toBe('added');
  });

  it('keeps no line that holds a secret value', async () => {
    const secret = 'my token is ghp_abcdefghijklmnopqrstuvwxyz0123456789';
    expect(await fromChat(secret)).toBe('secret');
    expect(await fromYou(secret)).toBe('secret');
    await fromYou('Call me Ada');
    expect(await editLine(t.db, t.workspaceId, await idOf('Call me Ada'), secret)).toBe('secret');
    expect(await texts()).toEqual(['Call me Ada']);
  });

  it('does not learn a forgotten line again from a chat', async () => {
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

  it('lets the user add a forgotten line back, which a chat may then repeat', async () => {
    await fromChat('I prefer pnpm');
    await removeLine(t.db, t.workspaceId, await idOf('I prefer pnpm'), { forget: true });
    expect(await fromYou('I prefer pnpm')).toBe('added');
    await removeLine(t.db, t.workspaceId, await idOf('I prefer pnpm'), { forget: false });
    expect(await fromChat('I prefer pnpm')).toBe('added');
  });

  it('marks an edited line as the user’s own and keeps its place', async () => {
    await fromChat('I prefer short answers');
    await fromChat('Call me Ada');
    const id = await idOf('I prefer short answers');
    expect(await editLine(t.db, t.workspaceId, id, 'I prefer long answers')).toBe('saved');
    const lines = await listLines(t.db, t.workspaceId);
    expect(lines.map((line) => [line.text, line.source])).toEqual([
      ['I prefer long answers', 'you'],
      ['Call me Ada', 'chat'],
    ]);
    expect(await editLine(t.db, t.workspaceId, id, 'call me ada')).toBe('duplicate');
    expect(await editLine(t.db, t.workspaceId, id, 'I prefer long answers.')).toBe('saved');
    expect(await editLine(t.db, t.workspaceId, randomUUID(), 'Anything')).toBe('missing');
  });

  it('refuses an edit that would overfill the list', async () => {
    await fill();
    const id = await idOf('0'.padEnd(100, 'a'));
    expect(await editLine(t.db, t.workspaceId, id, 'b'.repeat(101))).toBe('full');
    expect(await editLine(t.db, t.workspaceId, id, 'b'.repeat(100))).toBe('saved');
  });

  it('gives every chat the lines in the order they were kept', async () => {
    await fromChat('Call me Ada');
    await fromYou('I prefer pnpm');
    expect((await sparkPreferences(t.db, t.workspaceId)).aboutMe).toEqual([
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

describe('the About me routes', () => {
  async function view(): Promise<AboutMeView> {
    const response = await api().get('/api/about-me');
    expect(response.status).toBe(200);
    return aboutMeViewSchema.parse(response.body);
  }

  it('adds, edits and removes the user’s own lines', async () => {
    expect(await view()).toEqual({
      lines: [],
      usedChars: 0,
      maxChars: ABOUT_ME_MAX_CHARS,
      sentChars: 0,
    });
    const added = await api().send('post', '/api/about-me', { text: '  Call me Ada  ' });
    expect(added.status).toBe(201);
    const [line] = aboutMeViewSchema.parse(added.body).lines;
    expect(line).toMatchObject({ text: 'Call me Ada', source: 'you', conversationId: null });

    const edited = await api().send('patch', `/api/about-me/${line!.id}`, {
      text: 'Call me Grace',
    });
    expect(aboutMeViewSchema.parse(edited.body)).toMatchObject({
      lines: [{ id: line!.id, text: 'Call me Grace' }],
      usedChars: 'Call me Grace'.length,
      sentChars: 'Call me Grace'.length,
    });

    const removed = await api().send('delete', `/api/about-me/${line!.id}`);
    expect(aboutMeViewSchema.parse(removed.body).lines).toEqual([]);
  });

  it('names the chat a line came from', async () => {
    const chat = await openChat(t);
    await t.db.query(`UPDATE conversations SET title = 'Release notes' WHERE id = $1`, [chat]);
    const runId = await sendMessage(t, chat, 'I prefer short answers');
    await captureFromChatTurn(t.db, t.workspaceId, runId);
    expect((await view()).lines).toMatchObject([
      { source: 'chat', conversationId: chat, conversationTitle: 'Release notes' },
    ]);
  });

  it('refuses with the reason when a line cannot be kept', async () => {
    await api().send('post', '/api/about-me', { text: 'Call me Ada' });
    const duplicate = await api().send('post', '/api/about-me', { text: 'call me ada.' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toEqual({
      error: 'About me already has this line.',
      reason: 'duplicate',
    });
    const secret = await api().send('post', '/api/about-me', {
      text: 'my token is ghp_abcdefghijklmnopqrstuvwxyz0123456789',
    });
    expect(secret.status).toBe(409);
    expect(secret.body.reason).toBe('secret');
    await t.db.query('DELETE FROM about_me_lines');
    await fill();
    const full = await api().send('post', '/api/about-me', { text: 'One more' });
    expect(full.status).toBe(409);
    expect(full.body.reason).toBe('full');
    expect(full.body.error).toContain('About me is full');
  });

  it('refuses empty, long and multi-line text', async () => {
    for (const text of ['   ', 'a'.repeat(201), 'one\ntwo']) {
      expect((await api().send('post', '/api/about-me', { text })).status).toBe(400);
    }
    const missing = await api().send('patch', `/api/about-me/${randomUUID()}`, { text: 'x' });
    expect(missing.status).toBe(404);
  });

  it('forgets a removed line unless the removal is an undo', async () => {
    await fromChat('I prefer pnpm');
    await api().send('delete', `/api/about-me/${await idOf('I prefer pnpm')}?forget=false`);
    expect(await fromChat('I prefer pnpm')).toBe('added');
    await api().send('delete', `/api/about-me/${await idOf('I prefer pnpm')}`);
    expect(await fromChat('I prefer pnpm')).toBe('forgotten');
    const bad = await api().send('delete', `/api/about-me/${randomUUID()}?forget=maybe`);
    expect(bad.status).toBe(400);
  });

  it('reports how much of the list reaches chats beside long custom instructions', async () => {
    await fromYou('Call me Ada');
    await fromYou('I prefer pnpm');
    await t.db.query('UPDATE profiles SET agent_instructions = $2 WHERE workspace_id = $1', [
      t.workspaceId,
      'x'.repeat(8000),
    ]);
    expect(await view()).toMatchObject({
      usedChars: 'Call me AdaI prefer pnpm'.length,
      sentChars: 'Call me AdaI prefer pnpm'.length,
    });
  });
});
