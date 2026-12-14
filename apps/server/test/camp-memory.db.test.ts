import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile, mkdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { campMemoryStateSchema, type CampMemoryAction } from '@spark-outpost/contracts';
import * as verification from '../src/memory/camp/verify.ts';
import { campTurnNote } from '../src/memory/camp/note.ts';
import { withChatPrompt } from '../src/workflow/chat-turn-prompt.ts';
import type { Provider, ProviderTurn } from '../src/providers/provider.ts';
import { createTestApp, localClient } from './app-support.ts';
import { chatTurnInput, createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
let root: string;
let chat: string;
let id: string;
let api: ReturnType<typeof localClient>;
const url = () => '/api/memory/camps/' + id;
const input = () => ({
  ...chatTurnInput(t, chat, null),
  projectRoots: [root],
  userRequest: 'Fix failing tests',
});
const current = async () => campMemoryStateSchema.parse((await api.get(url()).expect(200)).body);
type Action<T> = T extends unknown ? Omit<T, 'revision'> : never;
const send = async (action: Action<CampMemoryAction>) =>
  campMemoryStateSchema.parse(
    (await api.send('post', url(), { ...action, revision: (await current()).revision }).expect(200))
      .body,
  );
const save = (folder: string, script: string) =>
  writeFile(
    join(folder, 'package.json'),
    JSON.stringify({ packageManager: 'pnpm@10.0.0', scripts: { test: script } }),
  );
async function pending() {
  const state = await send({ action: 'enable' });
  const { kind, fingerprint } = state.lessons.find((item) => item.kind === 'test')!;
  return { kind, fingerprint };
}
beforeEach(async () => {
  t = await createTestDb();
  root = await mkdtemp(join(tmpdir(), 'camp-check-'));
  await save(root, 'never expose this script');
  id = randomUUID();
  chat = (await startChat(t, 'Fix failing tests')).conversationId;
  await t.db.query(
    "INSERT INTO projects (id,workspace_id,name,root_path) VALUES ($1,$2,'Web',$3)",
    [id, t.workspaceId, root],
  );
  await t.db.query(
    'INSERT INTO conversation_projects(conversation_id,project_id,position) VALUES ($1,$2,0)',
    [chat, id],
  );
  api = localClient(createTestApp(t));
});
afterEach(async () => {
  await t.cleanup();
  await rm(root, { recursive: true, force: true });
});

it('delivers only the kept, relevant fact on the provider turn', async () => {
  let received = '';
  const provider: Provider = {
    name: 'claude',
    run(turn) {
      received = turn.turnPreamble ?? '';
      return (async function* () {})();
    },
  };
  const sent = async () => {
    const deps = await withChatPrompt(
      { db: t.db, providers: new Map([['claude', provider]]) },
      input(),
    );
    expect(deps.memoryDelivery?.()).toBeNull();
    for await (const output of deps.providers.get('claude')!.run({} as ProviderTurn)) void output;
    expect(deps.memoryDelivery?.()).toEqual({
      projectId: id,
      camp: received ? 1 : 0,
      campKinds: received ? ['test'] : [],
      aboutMe: 0,
      spark: 0,
      learned: 0,
      chars: received.length,
    });
    return received;
  };
  expect((await api.get(url()).expect(200)).body).toMatchObject({ enabled: false, lessons: [] });
  const item = await pending();
  expect(await sent()).not.toContain('test script');
  await send({ ...item, action: 'keep' });
  const note = await sent();
  expect(note).toContain('test script for pnpm');
  expect(note).not.toContain('never expose');
  expect(note).not.toContain('for dependencies');
  for (const override of [
    { userRequest: 'Hello' },
    { workspaceId: randomUUID() },
    { projectRoots: [root, root] },
    { parentRunId: randomUUID() },
    { workflowStarted: true },
    { assistant: true },
  ]) {
    expect(await campTurnNote(t.db, { ...input(), ...override }, '')).toEqual({
      text: '',
      kinds: [],
    });
  }
  await send({ action: 'disable' });
  expect(await sent()).not.toContain('test script');
  await send({ action: 'enable' });
  await send({ ...item, action: 'remove' });
  expect(await sent()).not.toContain('test script');
});

it('refuses forged, stale and conflicting approvals and bounds repeated decisions', async () => {
  const item = await pending();
  await api
    .send('post', url(), {
      ...item,
      revision: (await current()).revision,
      action: 'keep',
      text: 'override',
    })
    .expect(400);
  await api.get('/api/memory/camps/' + randomUUID()).expect(404);
  await send({ ...item, action: 'dismiss' });
  await api
    .send('post', url(), { ...item, revision: (await current()).revision, action: 'keep' })
    .expect(409);
  await send({ ...item, action: 'restore' });
  await save(root, 'changed');
  await api
    .send('post', url(), { ...item, revision: (await current()).revision, action: 'keep' })
    .expect(409);
  const next = await pending();
  const request = { ...next, action: 'keep', revision: (await current()).revision };
  const replies = await Promise.all([
    api.send('post', url(), request),
    api.send('post', url(), request),
  ]);
  expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await t.db.query('SELECT kind FROM camp_lessons')).rows).toEqual([{ kind: 'test' }]);
  await unlink(join(root, 'package.json'));
  expect(await campTurnNote(t.db, input(), '')).toEqual({ text: '', kinds: [] });
  expect((await send({ action: 'enable' })).lessons).toMatchObject([{ status: 'stale' }]);
});

it('verifies the active worktree and refuses a different camp even with identical files', async () => {
  await send({ action: 'keep', ...(await pending()) });
  const path = join(root, 'other');
  await mkdir(path);
  await save(path, 'never expose this script');
  const turn = { ...input(), projectRoots: [path] };
  expect(await campTurnNote(t.db, turn, '')).toEqual({ text: '', kinds: [] });
  await t.db.query(
    `INSERT INTO chat_worktrees(id,conversation_id,project_id,repo_root,path,branch,base_commit,owns_branch)
    VALUES ($1,$2,$3,$4,$5,'next','abc',true)`,
    [randomUUID(), chat, id, root, path],
  );
  expect(await campTurnNote(t.db, turn, '')).toEqual({
    text: expect.stringContaining('test script'),
    kinds: ['test'],
  });
  await writeFile(join(root, '.sparkignore'), 'package.json');
  expect(await campTurnNote(t.db, turn, '')).toEqual({ text: '', kinds: [] });
  await unlink(join(root, '.sparkignore'));
  await save(path, 'changed');
  expect(await campTurnNote(t.db, turn, '')).toEqual({ text: '', kinds: [] });
  expect(await campTurnNote(t.db, input(), '')).toEqual({ text: '', kinds: [] });
  const other = randomUUID();
  await t.db.query(
    "INSERT INTO projects (id,workspace_id,name,root_path,camp_lessons_enabled) VALUES ($1,$2,'Other',$3,true)",
    [other, t.workspaceId, path],
  );
  await t.db.query('UPDATE conversation_projects SET project_id=$1 WHERE conversation_id=$2', [
    other,
    chat,
  ]);
  await save(path, 'never expose this script');
  expect(await campTurnNote(t.db, turn, '')).toEqual({ text: '', kinds: [] });
});

it('does not let delayed writes reverse removal or disabling', async () => {
  const item = await pending();
  const original = await current();
  const keep = { ...item, action: 'keep', revision: original.revision };
  await api.send('post', url(), keep).expect(200);
  await send({ ...item, action: 'remove' });
  await api.send('post', url(), keep).expect(409);
  expect(await campTurnNote(t.db, input(), '')).toEqual({ text: '', kinds: [] });
  await send({ action: 'disable' });
  await api.send('post', url(), { action: 'enable', revision: original.revision }).expect(409);
  expect((await current()).enabled).toBe(false);
});

it('preserves decisions and allows disabling while the camp is slow', async () => {
  const item = await pending();
  const kept = await send({ ...item, action: 'keep' });
  const read = vi
    .spyOn(verification, 'verifyCamp')
    .mockRejectedValue(new verification.CampReadTimeout());
  try {
    expect(await current()).toMatchObject({ enabled: true, timedOut: true, lessons: [] });
    expect(await campTurnNote(t.db, input(), '')).toEqual({ text: '', kinds: [] });
    await api
      .send('post', url(), { action: 'remove', ...item, revision: kept.revision })
      .expect(503);
    expect((await send({ action: 'disable' })).enabled).toBe(false);
  } finally {
    read.mockRestore();
  }
  expect((await send({ action: 'enable' })).lessons).toContainEqual(
    expect.objectContaining({ ...item, status: 'kept' }),
  );
});

it('pairs a decision with its revision when another window saves during verification', async () => {
  const item = await pending();
  const before = await current();
  const verify = verification.verifyCamp;
  const read = vi.spyOn(verification, 'verifyCamp').mockImplementationOnce(async (folder) => {
    await api
      .send('post', url(), { ...item, action: 'keep', revision: before.revision })
      .expect(200);
    return verify(folder);
  });
  try {
    const snapshot = await current();
    const after = await current();
    expect(after.revision).not.toBe(before.revision);
    expect(after.lessons).toContainEqual(expect.objectContaining({ ...item, status: 'kept' }));
    expect([before, after]).toContainEqual(snapshot);
  } finally {
    read.mockRestore();
  }
});
