import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { BuilderChat } from '@spark-outpost/contracts';
import { sparkInstructions } from '../src/agents/acp/spark-instructions.ts';
import { captureMemoryCommand } from '../src/memory/chat-command.ts';
import { CAMP_MEMORY_HEADING } from '../src/memory/camp/prompt.ts';
import { chooseFound } from '../src/memory/camp/briefing.ts';
import { verifyCamp } from '../src/memory/camp/verify.ts';
import { applyMemoryCommand } from '../src/memory/command.ts';
import { sparkSession } from '../src/workflow/turn-facts.ts';
import type { RunInput } from '../src/workflow/run-input.ts';
import { createTestApp, localClient } from './app-support.ts';
import {
  chatTurnInput,
  connectCliProvider,
  createTestDb,
  startChat,
  type TestDb,
} from './support.ts';
import { sendMessage } from './turn-support.ts';

const PHRASE = 'prices are stored in quince cents';

let t: TestDb;
let root: string;
let storefront: string;
let atlas: string;

async function makeCamp(name: string, folder: string): Promise<string> {
  const id = randomUUID();
  await t.db.query(
    'INSERT INTO projects (id, workspace_id, name, root_path) VALUES ($1, $2, $3, $4)',
    [id, t.workspaceId, name, folder],
  );
  return id;
}

async function chatIn(...camps: string[]): Promise<string> {
  const { conversationId } = await startChat(t, 'Hello');
  for (const [position, camp] of camps.entries()) {
    await t.db.query(
      `INSERT INTO conversation_projects (conversation_id, project_id, position)
       VALUES ($1, $2, $3)`,
      [conversationId, camp, position],
    );
  }
  return conversationId;
}

async function told(chat: string, extra: Partial<RunInput> = {}): Promise<string> {
  const input = { ...chatTurnInput(t, chat, null), projectRoots: [root], ...extra };
  return sparkInstructions(await sparkSession(t.db, input), true, true);
}

const teach = (text: string, section: 'setup' | 'never' | 'know') =>
  applyMemoryCommand(t.db, t.workspaceId, {
    operationId: randomUUID(),
    target: { kind: 'camp', campId: storefront, expectedName: 'Storefront', section },
    text,
    origin: { conversationId: null },
  });

beforeEach(async () => {
  t = await createTestDb();
  await connectCliProvider(t, 'claude');
  root = await mkdtemp(join(tmpdir(), 'camp-told-'));
  storefront = await makeCamp('Storefront', root);
  atlas = await makeCamp('Atlas', '/nowhere/atlas');
  await teach(PHRASE, 'know');
});

afterEach(async () => {
  await t.cleanup();
  await rm(root, { recursive: true, force: true });
});

it('reaches a chat in that one camp and no other camp, several camps, no camp or Ask Spark', async () => {
  const chat = await chatIn(storefront);
  expect(await told(chat)).toContain(PHRASE);
  expect(await told(chat, { parentRunId: randomUUID() })).toContain(PHRASE);
  expect(await told(chat, { assistant: true })).not.toContain(CAMP_MEMORY_HEADING);
  expect(await told(await chatIn(atlas))).not.toContain(CAMP_MEMORY_HEADING);
  expect(await told(await chatIn(storefront, atlas))).not.toContain(CAMP_MEMORY_HEADING);
  expect(await told(await chatIn())).not.toContain(CAMP_MEMORY_HEADING);
});

it('stays out of the chat that builds Sparks', async () => {
  const api = localClient(createTestApp(t));
  const reply = await api.send('post', '/api/crew/builder', { id: randomUUID() });
  expect(reply.status).toBeLessThan(300);
  const { conversationId } = reply.body as BuilderChat;
  await t.db.query(
    'INSERT INTO conversation_projects (conversation_id, project_id, position) VALUES ($1, $2, 0)',
    [conversationId, storefront],
  );
  expect(await told(conversationId)).not.toContain(CAMP_MEMORY_HEADING);
});

it('writes each part under its opening and keeps a ban a ban', async () => {
  await teach('Push to main', 'never');
  await teach("Don't touch legacy/", 'never');
  await teach('Run `pnpm lint` before a push', 'setup');
  expect(await told(await chatIn(storefront))).toContain(
    [
      'To get it running:',
      '- Run `pnpm lint` before a push',
      'Never:',
      '- Never push to main',
      "- Don't touch legacy/",
      'Good to know:',
      `- ${PHRASE}`,
    ].join('\n'),
  );
});

it('sends a fact from package.json only while this checkout still agrees', async () => {
  const save = (folder: string, version: string) =>
    writeFile(join(folder, 'package.json'), JSON.stringify({ packageManager: `pnpm@${version}` }));
  await save(root, '10.0.0');
  const [fact] = await verifyCamp(root);
  const camp = { id: storefront, name: 'Storefront', root_path: root };
  await chooseFound(t.db, t.workspaceId, camp, {
    action: 'add',
    kind: fact!.kind,
    fingerprint: fact!.fingerprint,
  });
  const chat = await chatIn(storefront);
  expect(await told(chat)).toContain('uses pnpm');
  const worktree = await mkdtemp(join(tmpdir(), 'camp-worktree-'));
  try {
    await save(worktree, '11.0.0');
    const elsewhere = await told(chat, { projectRoots: [worktree] });
    expect(elsewhere).not.toContain('uses pnpm');
    expect(elsewhere).toContain(PHRASE);
  } finally {
    await rm(worktree, { recursive: true, force: true });
  }
  await save(root, '11.0.0');
  expect(await told(chat)).not.toContain('uses pnpm');
});

it('saves “for this camp, remember …” from a chat in one camp and nothing from any other', async () => {
  const say = async (chat: string, text: string) =>
    captureMemoryCommand(t.db, t.workspaceId, await sendMessage(t, chat, text));
  const saved = await say(await chatIn(storefront), 'For this camp, remember never edit legacy/');
  expect(saved).toMatchObject({
    outcome: 'added',
    target: { kind: 'camp', campId: storefront, name: 'Storefront' },
  });
  const { rows } = await t.db.query('SELECT section, source, body FROM camp_memory_lines');
  expect(rows).toContainEqual({ section: 'never', source: 'chat', body: 'never edit legacy/' });
  expect(await say(await chatIn(), 'For this camp, remember tabs')).toBe('refused');
  const both = await chatIn(storefront, atlas);
  expect(await say(both, 'For this project, remember tabs')).toBe('refused');
  expect((await t.db.query('SELECT 1 FROM about_me_lines')).rows).toEqual([]);
});

it('saves nothing when the chat left that one camp after the command was read', async () => {
  const save = (conversationId: string) =>
    applyMemoryCommand(t.db, t.workspaceId, {
      operationId: randomUUID(),
      target: { kind: 'camp', campId: storefront, expectedName: 'Storefront', section: 'know' },
      text: 'Use tabs',
      origin: { conversationId },
    });
  for (const chat of [await chatIn(storefront, atlas), await chatIn(atlas), await chatIn()]) {
    expect(await save(chat)).toMatchObject({ outcome: 'target_mismatch', reason: 'no_camp' });
  }
  expect(await save(await chatIn(storefront))).toMatchObject({ outcome: 'added' });
});
