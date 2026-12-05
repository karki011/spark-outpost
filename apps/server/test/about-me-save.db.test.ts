import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ABOUT_ME_MAX_CHARS,
  aboutMeRows,
  aboutMeViewSchema,
  type AboutMeView,
} from '@spark-outpost/contracts';
import { captureFromChatTurn } from '../src/about-me/capture.ts';
import { addLine, listLines, removeLine, replaceLines } from '../src/about-me/store.ts';
import { withTransaction } from '../src/persistence/db.ts';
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

const SECRET = 'my token is ghp_abcdefghijklmnopqrstuvwxyz0123456789';
const hundred = (at: number | string) => `${at}`.padEnd(100, 'a');
const FULL = Array.from({ length: ABOUT_ME_MAX_CHARS / 100 }, (_, at) => hundred(at));

const fromChat = (text: string) =>
  withTransaction(t.db, (client) =>
    addLine(client, t.workspaceId, { text, conversationId: null, messageId: null }),
  );
const save = (text: string) =>
  withTransaction(t.db, (client) => replaceLines(client, t.workspaceId, aboutMeRows(text)));

async function texts(): Promise<string[]> {
  return (await listLines(t.db, t.workspaceId)).map((line) => line.text);
}

async function forgottenKeys(): Promise<string[]> {
  const { rows } = await t.db.query<{ text_key: string }>(
    'SELECT text_key FROM about_me_forgotten WHERE workspace_id = $1 ORDER BY text_key',
    [t.workspaceId],
  );
  return rows.map((row) => row.text_key);
}

async function learnInChat(text: string): Promise<string> {
  const chat = await openChat(t);
  const runId = await sendMessage(t, chat, text);
  expect(await captureFromChatTurn(t.db, t.workspaceId, runId)).toMatchObject({ outcome: 'added' });
  return chat;
}

describe('saving the About me document', () => {
  it('keeps an unchanged line as it was and marks new rows as the user’s own', async () => {
    const chat = await learnInChat('I prefer short answers');
    const [learned] = await listLines(t.db, t.workspaceId);
    expect(await save('## Style\n- I prefer short answers\n- Call me Ada')).toBe('saved');
    const lines = await listLines(t.db, t.workspaceId);
    expect(lines).toMatchObject([
      { text: '## Style', kind: 'heading', source: 'you', conversationId: null },
      { text: 'I prefer short answers', kind: 'line', source: 'chat', conversationId: chat },
      { text: 'Call me Ada', kind: 'line', source: 'you', conversationId: null },
    ]);
    expect(lines[1]).toEqual(learned);
  });

  it('keeps the line when only case, spacing or closing punctuation changed', async () => {
    await learnInChat('I prefer short answers');
    const [learned] = await listLines(t.db, t.workspaceId);
    await save('i prefer  short answers.');
    const [line, ...others] = await listLines(t.db, t.workspaceId);
    expect(others).toEqual([]);
    expect(line).toMatchObject({
      id: learned!.id,
      text: 'i prefer  short answers.',
      source: 'chat',
      createdAt: learned!.createdAt,
    });
    expect(await forgottenKeys()).toEqual([]);
  });

  it('forgets a removed line so a chat does not learn it again', async () => {
    await fromChat('I prefer pnpm');
    await fromChat('Call me Ada');
    await save('Call me Ada');
    expect(await texts()).toEqual(['Call me Ada']);
    expect(await forgottenKeys()).toEqual(['i prefer pnpm']);
    expect(await fromChat('I prefer pnpm!')).toBe('forgotten');
    expect(await texts()).toEqual(['Call me Ada']);
  });

  it('keeps a line a chat taught while the document was being edited', async () => {
    await save('Call me Ada');
    await fromChat('I prefer pnpm');
    const outcome = await withTransaction(t.db, (client) =>
      replaceLines(
        client,
        t.workspaceId,
        aboutMeRows('Call me Ada\nI prefer tabs'),
        aboutMeRows('Call me Ada'),
      ),
    );
    expect(outcome).toBe('saved');
    const lines = await listLines(t.db, t.workspaceId);
    expect(lines.map((line) => [line.text, line.source])).toEqual([
      ['Call me Ada', 'you'],
      ['I prefer tabs', 'you'],
      ['I prefer pnpm', 'chat'],
    ]);
    expect(await fromChat('I prefer pnpm')).toBe('duplicate');
  });

  it('removes a line the user deleted from the document they started from', async () => {
    await save('Call me Ada');
    await fromChat('I prefer pnpm');
    await withTransaction(t.db, (client) =>
      replaceLines(
        client,
        t.workspaceId,
        aboutMeRows('Call me Ada'),
        aboutMeRows('Call me Ada\nI prefer pnpm'),
      ),
    );
    expect((await listLines(t.db, t.workspaceId)).map((line) => line.text)).toEqual([
      'Call me Ada',
    ]);
    expect(await fromChat('I prefer pnpm')).toBe('forgotten');
  });

  it('learns a line again once the user typed it back', async () => {
    await fromChat('I prefer pnpm');
    await save('');
    expect(await texts()).toEqual([]);
    await save('I prefer pnpm');
    expect(await forgottenKeys()).toEqual([]);
    const [line] = await listLines(t.db, t.workspaceId);
    await removeLine(t.db, t.workspaceId, line!.id, { forget: false });
    expect(await fromChat('I prefer pnpm')).toBe('added');
  });

  it('stores the rows in the order of the document', async () => {
    await save('one\ntwo\nthree');
    await save('three\n## Middle\none\nfour\ntwo');
    expect(await texts()).toEqual(['three', '## Middle', 'one', 'four', 'two']);
  });

  it('allows the same heading twice and replaces headings on every save', async () => {
    expect(await save('## Git\nAlways use pnpm\n## Git\nNever force push')).toBe('saved');
    expect(await texts()).toEqual(['## Git', 'Always use pnpm', '## Git', 'Never force push']);
    await save('## Tools\nAlways use pnpm');
    expect(await texts()).toEqual(['## Tools', 'Always use pnpm']);
    expect(await forgottenKeys()).toEqual(['never force push']);
  });

  it.each([
    ['too long', `Call me Ada\n${'a'.repeat(201)}`, { reason: 'too_long', rows: [2] }],
    ['a secret', `New line\n\n${SECRET}`, { reason: 'secret', rows: [2] }],
    ['a repeat', 'New line\nCall me Ada\nnew line.', { reason: 'duplicate', rows: [1, 3] }],
    ['past the limit', [...FULL, 'b'].join('\n'), { reason: 'full', rows: [] }],
  ])('writes nothing when the document is refused for %s', async (_why, text, refusal) => {
    await fromChat('Call me Ada');
    await fromChat('I prefer pnpm');
    const before = await listLines(t.db, t.workspaceId);
    expect(await save(text)).toEqual(refusal);
    expect(await listLines(t.db, t.workspaceId)).toEqual(before);
    expect(await forgottenKeys()).toEqual([]);
  });

  it('takes a document that fills the list exactly', async () => {
    expect(await save(FULL.join('\n'))).toBe('saved');
    expect(await save([...FULL.slice(1), `## ${'b'.repeat(97)}`].join('\n'))).toBe('saved');
    expect((await texts()).join('')).toHaveLength(ABOUT_ME_MAX_CHARS);
  });

  it('ends with one whole document when two saves arrive at the same moment', async () => {
    const first = FULL.map((row) => `${row.slice(0, -1)}x`);
    const second = FULL.map((row) => `${row.slice(0, -1)}y`);
    await save(FULL.join('\n'));
    const outcomes = await Promise.all([save(first.join('\n')), save(second.join('\n'))]);
    expect(outcomes).toEqual(['saved', 'saved']);
    const stored = await texts();
    expect([first, second]).toContainEqual(stored);
    expect(stored.join('')).toHaveLength(ABOUT_ME_MAX_CHARS);
  });
});

describe('the About me routes', () => {
  async function view(): Promise<AboutMeView> {
    const response = await api().get('/api/about-me');
    expect(response.status).toBe(200);
    return aboutMeViewSchema.parse(response.body);
  }

  const put = (text: unknown) => api().send('put', '/api/about-me', { text });

  it('saves the whole document and returns it as the editor shows it', async () => {
    expect(await view()).toEqual({
      text: '',
      lines: [],
      usedChars: 0,
      maxChars: ABOUT_ME_MAX_CHARS,
      sentChars: 0,
    });
    const saved = await put('## Names\n\n-   Call me Ada  \n1. Run `pnpm check` first\n');
    expect(saved.status).toBe(200);
    const text = '## Names\nCall me Ada\nRun `pnpm check` first';
    expect(aboutMeViewSchema.parse(saved.body)).toMatchObject({
      text,
      lines: [
        { text: '## Names', kind: 'heading', source: 'you' },
        { text: 'Call me Ada', kind: 'line', source: 'you', conversationId: null },
        { text: 'Run `pnpm check` first', kind: 'line', source: 'you' },
      ],
      usedChars: text.length - 2,
      sentChars: text.length - 2,
    });
    expect(await view()).toEqual(saved.body);

    const emptied = await put('  \n');
    expect(aboutMeViewSchema.parse(emptied.body)).toMatchObject({ text: '', lines: [] });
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

  it('refuses with a sentence that names the rows, and saves nothing', async () => {
    await put('Call me Ada');
    const refusals = [
      [
        `one\n\n${'a'.repeat(201)}`,
        { error: 'Row 2 is longer than 200 characters.', reason: 'too_long', rows: [2] },
      ],
      [
        `${'a'.repeat(201)}\nfine\n${'b'.repeat(201)}`,
        { error: 'Rows 1 and 3 are longer than 200 characters.', reason: 'too_long', rows: [1, 3] },
      ],
      [
        `one\n${SECRET}`,
        {
          error: 'Row 2 looks like a password, key or token. About me does not keep secrets.',
          reason: 'secret',
          rows: [2],
        },
      ],
      [
        'one\nCall me Ada\nthree\n\n- call me ada.',
        { error: 'Rows 2 and 4 say the same thing.', reason: 'duplicate', rows: [2, 4] },
      ],
      [
        'x\ny\nX\nz\nx.',
        { error: 'Rows 1, 3 and 5 say the same thing.', reason: 'duplicate', rows: [1, 3, 5] },
      ],
      [
        [...FULL, 'b'].join('\n'),
        {
          error: 'About me holds 1,500 characters. Shorten or remove rows.',
          reason: 'full',
          rows: [],
        },
      ],
    ] as const;
    for (const [text, body] of refusals) {
      const refused = await put(text);
      expect(refused.status).toBe(409);
      expect(refused.body).toEqual(body);
    }
    expect((await view()).text).toBe('Call me Ada');
  });

  it('refuses a body that is not a document', async () => {
    expect((await put('a\n'.repeat(2001))).status).toBe(400);
    expect((await put(7)).status).toBe(400);
    expect((await api().send('put', '/api/about-me', {})).status).toBe(400);
    expect((await api().send('post', '/api/about-me', { text: 'Call me Ada' })).status).toBe(404);
  });

  it('forgets a removed line unless the removal is an undo', async () => {
    const idOf = async (text: string) =>
      (await view()).lines.find((line) => line.text === text)!.id;
    await fromChat('I prefer pnpm');
    await api().send('delete', `/api/about-me/${await idOf('I prefer pnpm')}?forget=false`);
    expect(await fromChat('I prefer pnpm')).toBe('added');
    await api().send('delete', `/api/about-me/${await idOf('I prefer pnpm')}`);
    expect(await fromChat('I prefer pnpm')).toBe('forgotten');
    const bad = await api().send(
      'delete',
      '/api/about-me/7f1c8a52-3a59-4c5e-9d55-0d2b1c4f8a10?forget=maybe',
    );
    expect(bad.status).toBe(400);
  });

  it('reports how much of the list reaches chats beside long custom instructions', async () => {
    await put('Call me Ada\nI prefer pnpm');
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
