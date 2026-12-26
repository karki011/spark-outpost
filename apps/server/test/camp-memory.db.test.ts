import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addCampMemoryResponseSchema,
  campBriefingSchema,
  campMemoryListSchema,
  editCampMemoryResponseSchema,
  type CampSection,
} from '@spark-outpost/contracts';
import { chooseFound } from '../src/memory/camp/briefing.ts';
import { returnCampLines, sweepRemovedCampLines } from '../src/memory/camp/removed.ts';
import { verifyCamp } from '../src/memory/camp/verify.ts';
import { undoMemoryCommand } from '../src/memory/command.ts';
import { removeProject, restoreProject } from '../src/projects/project-removal.ts';
import { createTestApp, localClient } from './app-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let root: string;
let camp: string;
let api: ReturnType<typeof localClient>;
const url = () => `/api/memory/camps/${camp}`;
const briefing = async () => campBriefingSchema.parse((await api.get(url()).expect(200)).body);

const manifest = (script: string) =>
  writeFile(
    join(root, 'package.json'),
    JSON.stringify({ packageManager: 'pnpm@10.0.0', scripts: { test: script } }),
  );

async function add(text: string, section: CampSection = 'know', operationId = randomUUID()) {
  const reply = await api.send('post', `${url()}/lines`, { operationId, section, text });
  expect(reply.status).toBe(200);
  return addCampMemoryResponseSchema.parse(reply.body);
}

async function edit(lineId: string, change: object) {
  const reply = await api.send('patch', `${url()}/lines/${lineId}`, change);
  expect(reply.status).toBe(200);
  return editCampMemoryResponseSchema.parse(reply.body);
}

const found = async (kind: string) => (await briefing()).found.find((fact) => fact.kind === kind)!;
const choose = (action: string, { kind, fingerprint }: { kind: string; fingerprint: string }) =>
  api.send('post', `${url()}/found`, { action, kind, fingerprint });

beforeEach(async () => {
  t = await createTestDb();
  root = await realpath(await mkdtemp(join(tmpdir(), 'camp-briefing-')));
  camp = randomUUID();
  await t.db.query(
    "INSERT INTO projects (id, workspace_id, name, root_path) VALUES ($1, $2, 'Storefront', $3)",
    [camp, t.workspaceId, root],
  );
  api = localClient(createTestApp(t));
});

afterEach(async () => {
  await t.cleanup();
  await rm(root, { recursive: true, force: true });
});

describe('what the user writes', () => {
  it('keeps each line in its part, once, and answers a repeated save with the first result', async () => {
    const operationId = randomUUID();
    const first = await add('Start `pnpm mock:pay` first.', 'setup', operationId);
    const again = await add('Start `pnpm mock:pay` first.', 'setup', operationId);
    expect(again.result).toEqual(first.result);
    expect(first.result).toMatchObject({
      outcome: 'added',
      target: { kind: 'camp', campId: camp, name: 'Storefront' },
    });
    expect((await add('start `pnpm mock:pay` first', 'know')).result.outcome).toBe('duplicate');
    expect((await briefing()).lines).toMatchObject([
      { section: 'setup', text: 'Start `pnpm mock:pay` first', source: 'user', revision: 1 },
    ]);
    const reused = { operationId, section: 'never', text: 'Start `pnpm mock:pay` first.' };
    await api.send('post', `${url()}/lines`, reused).expect(409);
  });

  it('refuses a secret, a long line and a full briefing without saving part of it', async () => {
    const secret = `token ghp_${'a1B2'.repeat(9)}`;
    expect((await add(secret)).result.outcome).toBe('secret');
    expect((await add('a'.repeat(201))).result).toMatchObject({
      outcome: 'invalid',
      reason: 'too_long',
    });
    for (let index = 0; index < 20; index += 1) await add(`Fact ${index}`);
    expect((await add('One more')).result.outcome).toBe('full');
    expect((await briefing()).lines).toHaveLength(20);
  });

  it('edits words and part together, and refuses an edit made from an older copy', async () => {
    const { lineId } = (await add('Prices are in dollars')).result;
    const moved = await edit(lineId!, {
      text: 'Prices are in dollars',
      section: 'never',
      revision: 1,
    });
    expect(moved).toMatchObject({ outcome: 'saved', revision: 2 });
    const reworded = await edit(lineId!, {
      text: 'Prices are in cents',
      section: 'know',
      revision: 2,
    });
    expect(reworded).toMatchObject({ outcome: 'saved', revision: 3 });
    expect(reworded.view.lines).toMatchObject([{ section: 'know', text: 'Prices are in cents' }]);
    const stale = { text: 'Prices are in yen', section: 'know', revision: 1 };
    expect((await edit(lineId!, stale)).outcome).toBe('conflict');
  });

  it('undoes a save only while the line still says what was saved', async () => {
    const saved = (await add('Emails are sent by the worker')).result;
    const kept = (await add('The store resets on Sundays')).result;
    await edit(kept.lineId!, { text: 'It resets on Mondays', section: 'know', revision: 1 });
    const undo = async (id: string) => (await undoMemoryCommand(t.db, t.workspaceId, id))?.outcome;
    expect(await undo(saved.operationId)).toBe('undone');
    expect(await undo(kept.operationId)).toBe('changed');
    expect((await briefing()).lines.map((line) => line.text)).toEqual(['It resets on Mondays']);
  });

  it('lists every camp with the start of its briefing, the last changed first', async () => {
    const other = randomUUID();
    await t.db.query(
      "INSERT INTO projects (id, workspace_id, name, root_path) VALUES ($1, $2, 'Atlas', '/x/atlas')",
      [other, t.workspaceId],
    );
    await add('push to main', 'never');
    const { camps } = campMemoryListSchema.parse((await api.get('/api/memory/camps')).body);
    expect(camps).toMatchObject([
      { id: camp, lines: 1, preview: [{ section: 'never', text: 'push to main' }] },
      { id: other, lines: 0, preview: [], changedAt: null },
    ]);
  });

  it('gives the briefing back when a removed camp is restored, and forgets it after a day', async () => {
    await add('Prices are in cents');
    const removed = await removeProject(t.db, t.workspaceId, camp);
    await api.get(url()).expect(404);
    await sweepRemovedCampLines(t.db);
    await restoreProject(t.db, t.workspaceId, removed);
    expect((await briefing()).lines).toHaveLength(1);
    await removeProject(t.db, t.workspaceId, camp);
    await t.db.query("UPDATE camp_memory_lines SET removed_at = now() - interval '2 days'");
    await sweepRemovedCampLines(t.db);
    expect((await t.db.query('SELECT 1 FROM camp_memory_lines')).rows).toEqual([]);
  });

  it('can still undo a chat’s save after the camp was removed and restored', async () => {
    const saved = (await add('Prices are in cents')).result;
    const removed = await removeProject(t.db, t.workspaceId, camp);
    expect((await undoMemoryCommand(t.db, t.workspaceId, saved.operationId))?.outcome).toBe(
      'changed',
    );
    await restoreProject(t.db, t.workspaceId, removed);
    expect((await undoMemoryCommand(t.db, t.workspaceId, saved.operationId))?.outcome).toBe(
      'undone',
    );
    expect((await briefing()).lines).toEqual([]);
  });

  it('joins the briefing of a camp already at that folder when a removal is undone', async () => {
    await add('Prices are in cents');
    const moved = (await add('Refunds are slow')).result;
    const removed = await removeProject(t.db, t.workspaceId, camp);
    camp = randomUUID();
    await t.db.query(
      "INSERT INTO projects (id, workspace_id, name, root_path) VALUES ($1, $2, 'Again', $3)",
      [camp, t.workspaceId, removed.project.rootPath],
    );
    await add('Prices are in cents');
    await restoreProject(t.db, t.workspaceId, removed);
    const texts = async () => (await briefing()).lines.map((line) => line.text);
    expect(await texts()).toEqual(['Prices are in cents', 'Refunds are slow']);
    const undone = await undoMemoryCommand(t.db, t.workspaceId, moved.operationId);
    expect(undone?.outcome).toBe('undone');
    expect(await texts()).toEqual(['Prices are in cents']);
  });

  it('keeps lines parked when the camp they would join is gone', async () => {
    await add('Prices are in cents');
    await removeProject(t.db, t.workspaceId, camp);
    await expect(returnCampLines(t.db, t.workspaceId, camp, randomUUID())).rejects.toThrow();
    const { rows } = await t.db.query(
      'SELECT project_id FROM camp_memory_lines WHERE removed_at IS NOT NULL',
    );
    expect(rows).toEqual([{ project_id: camp }]);
  });

  it('moves nothing out of a camp that was never removed', async () => {
    await add('Prices are in cents');
    const other = randomUUID();
    await t.db.query(
      "INSERT INTO projects (id, workspace_id, name, root_path) VALUES ($1, $2, 'Other', $3)",
      [other, t.workspaceId, join(root, 'other')],
    );
    await returnCampLines(t.db, t.workspaceId, camp, other);
    expect((await briefing()).lines).toHaveLength(1);
  });

  it('answers 404 for a camp or line that is not there', async () => {
    await api.get(`/api/memory/camps/${randomUUID()}`).expect(404);
    const { lineId } = (await add('Prices are in cents')).result;
    await api.send('delete', `${url()}/lines/${lineId}`).expect(200);
    await api.send('delete', `${url()}/lines/${lineId}`).expect(404);
  });
});

describe('what Spark finds in package.json', () => {
  it('offers a fact, adds it only when chosen and pauses it when the file changes', async () => {
    await manifest('vitest');
    const fact = await found('test');
    expect((await briefing()).lines).toEqual([]);
    await choose('add', fact).then((reply) => expect(reply.status).toBe(200));
    expect(await briefing()).toMatchObject({
      lines: [{ source: 'project', section: 'setup', paused: false }],
      found: [{ kind: 'manager' }],
    });
    await manifest('jest');
    expect((await briefing()).lines).toMatchObject([{ paused: true }]);
    await choose('add', fact).then((reply) => expect(reply.status).toBe(409));
    await choose('add', await found('test')).then((reply) => expect(reply.status).toBe(200));
    expect((await briefing()).lines).toMatchObject([{ paused: false }]);
    await unlink(join(root, 'package.json'));
    expect((await briefing()).lines).toMatchObject([{ paused: true }]);
  });

  it('keeps the old fact when a longer one does not fit', async () => {
    const manager = (name: string) =>
      writeFile(join(root, 'package.json'), JSON.stringify({ packageManager: `${name}@10.0.0` }));
    await manager('npm');
    await choose('add', await found('manager'));
    const used = (await briefing()).usedChars;
    for (let index = 0; index < 7; index += 1) await add(`${index}${'a'.repeat(199)}`);
    await add('b'.repeat(1500 - 1400 - used));
    expect((await briefing()).usedChars).toBe(1500);
    await manager('pnpm');
    await choose('add', await found('manager')).then((reply) => expect(reply.status).toBe(409));
    expect((await briefing()).lines).toContainEqual(
      expect.objectContaining({ text: 'This camp uses npm for dependencies', paused: true }),
    );
  });

  it('adds nothing for a camp removed in the meantime', async () => {
    await manifest('vitest');
    const fact = await found('manager');
    await removeProject(t.db, t.workspaceId, camp);
    const gone = { id: camp, name: 'Storefront', root_path: root };
    const choice = { action: 'add' as const, kind: fact.kind, fingerprint: fact.fingerprint };
    expect(await chooseFound(t.db, t.workspaceId, gone, choice)).toBe('missing');
    expect((await t.db.query('SELECT 1 FROM camp_memory_lines')).rows).toEqual([]);
  });

  it('does not offer a dismissed or removed fact again until it changes', async () => {
    await manifest('vitest');
    await choose('dismiss', await found('manager'));
    await choose('add', await found('test'));
    const [line] = (await briefing()).lines;
    await api.send('delete', `${url()}/lines/${line!.id}`).expect(200);
    expect((await briefing()).found).toEqual([]);
    await manifest('jest');
    expect((await briefing()).found).toMatchObject([{ kind: 'test' }]);
  });

  it('makes a reworded fact the user’s own line, which no longer pauses', async () => {
    await manifest('vitest');
    await choose('add', await found('test'));
    const [line] = (await briefing()).lines;
    const text = 'Add --run to pnpm test';
    await edit(line!.id, { text, section: 'setup', revision: line!.revision });
    expect((await briefing()).found.map((fact) => fact.kind)).toEqual(['manager']);
    await manifest('jest');
    expect((await briefing()).lines).toMatchObject([{ text, source: 'user', paused: false }]);
  });

  it.each(['reworded', 'removed'])(
    'keeps a newer fact dismissed when the paused line before it is %s',
    async (change) => {
      await manifest('vitest');
      await choose('add', await found('test'));
      const [line] = (await briefing()).lines;
      await manifest('jest');
      await choose('dismiss', await found('test'));
      if (change === 'removed') await api.send('delete', `${url()}/lines/${line!.id}`).expect(200);
      else await edit(line!.id, { text: 'Use --run', section: 'setup', revision: line!.revision });
      const after = await briefing();
      expect(after.lines.map((kept) => kept.text)).toEqual(
        change === 'removed' ? [] : ['Use --run'],
      );
      expect(after.found.map((fact) => fact.kind)).toEqual(['manager']);
    },
  );

  it('turns a camp lesson kept before briefings into a line, and drops one that changed since', async () => {
    await manifest('vitest');
    const [fact] = await verifyCamp(root);
    await t.db.query(
      `INSERT INTO camp_lessons (project_id, kind, fingerprint, kept)
       VALUES ($1, 'manager', $2, true), ($1, 'test', $3, true)`,
      [camp, fact!.fingerprint, 'a'.repeat(64)],
    );
    expect((await briefing()).lines).toMatchObject([
      { text: 'This camp uses pnpm for dependencies' },
    ]);
    expect((await briefing()).lines).toHaveLength(1);
    expect((await t.db.query('SELECT kind FROM camp_lessons')).rows).toEqual([]);
    expect((await briefing()).found).toMatchObject([{ kind: 'test' }]);
  });
});
