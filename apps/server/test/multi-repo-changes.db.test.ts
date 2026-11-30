import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { changeDiffSchema, changePageSchema, changeSummarySchema } from '@spark-outpost/contracts';
import { setConversationProjects } from '../src/persistence/conversation-projects.ts';
import { createConversation } from '../src/persistence/conversations.ts';
import { listFileReverts } from '../src/persistence/file-reverts.ts';
import { snapshotOtherRoots } from '../src/projects/run-changes.ts';
import { createProject } from '../src/projects/projects.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { createTestApp, LOCAL_HEADERS } from './app-support.ts';
import {
  changeSet,
  check,
  gitIn,
  revert,
  runFacts,
  runTurn,
  scriptedAgent,
  type Ops,
} from './file-revert-support.ts';
import { createTestDb, type TestDb } from './support.ts';
import { gitRepo, removeRepo } from './turn-support.ts';
import { connectAgents, startTurnWorker } from './turn-worker.ts';

let t: TestDb;
let worker: Worker;
let queue: Ops[];
let api: string;
let web: string;

beforeEach(async () => {
  t = await createTestDb();
  [api, web] = await Promise.all([gitRepo(), gitRepo()]);
  queue = [];
  await connectAgents(t);
  const agent = scriptedAgent(queue);
  worker = startTurnWorker(t, { providers: new Map([[agent.name, agent]]) });
});

afterEach(async () => {
  await worker.stop();
  await t.cleanup();
  await Promise.all([removeRepo(api), removeRepo(web)]);
});

async function twoRepoTurn() {
  const conversation = await createConversation(t.db, t.workspaceId, randomUUID());
  const first = (await createProject(t.db, t.workspaceId, api)).project;
  const second = (await createProject(t.db, t.workspaceId, web)).project;
  await setConversationProjects(t.db, t.workspaceId, conversation.id, [first.id, second.id]);
  queue.push({
    write: { 'notes.txt': 'api notes\n' },
    writeAt: {
      [path.join(web, 'notes.txt')]: 'web notes\n',
      [path.join(web, 'fresh.txt')]: 'not added yet\n',
      [path.join(web, 'staged.txt')]: 'added to the index\n',
    },
  });
  const runId = await runTurn(t, conversation.id);
  gitIn(web, 'add', 'staged.txt');
  await writeFile(path.join(web, 'later.txt'), 'the user, after the turn\n');
  const facts = await runFacts(t, runId);
  return { runId, conversationId: conversation.id, ...facts, api: first, web: second };
}

const get = (app: ReturnType<typeof createTestApp>, route: string) =>
  request(app).get(route).set(LOCAL_HEADERS);

function tagged(entries: Awaited<ReturnType<typeof changeSet>>['entries']) {
  return entries.map((entry) => [entry.repo, entry.listed.file.path, entry.listed.untracked]);
}

describe('changes across linked repos', { timeout: 60_000 }, () => {
  it('lists both repos, flags untracked new files and totals each repo', async () => {
    const turn = await twoRepoTurn();
    const set = await changeSet(t, turn.taskId);
    expect(tagged(set.entries)).toEqual([
      [turn.api.id, 'notes.txt', undefined],
      [turn.web.id, 'fresh.txt', true],
      [turn.web.id, 'notes.txt', undefined],
      [turn.web.id, 'staged.txt', undefined],
    ]);

    const app = createTestApp(t);
    const summary = changeSummarySchema.parse(
      (await get(app, `/api/tasks/${turn.taskId}/changes/summary`).expect(200)).body,
    );
    expect(summary).toMatchObject({ files: 4, added: 4, removed: 2 });
    expect(summary.repos?.map((repo) => [repo.id, repo.files])).toEqual([
      [turn.api.id, 1],
      [turn.web.id, 3],
    ]);
    expect(summary.repos?.[1]?.branch).toBe(gitIn(web, 'branch', '--show-current').trim());
    expect(summary.quietRepos).toEqual([]);
    expect(JSON.stringify(summary)).not.toContain(web);

    const page = changePageSchema.parse(
      (
        await get(app, `/api/tasks/${turn.taskId}/changes/files`)
          .query({ repo: turn.web.id })
          .expect(200)
      ).body,
    );
    expect(page.files.map((file) => file.path)).toEqual(['fresh.txt', 'notes.txt', 'staged.txt']);
    expect(page.folders).toEqual([{ path: '', repo: turn.web.id, start: 0, count: 3 }]);

    const diff = changeDiffSchema.parse(
      (
        await get(app, `/api/tasks/${turn.taskId}/changes/diff`)
          .query({ runId: turn.runId, path: 'notes.txt', repo: turn.web.id })
          .expect(200)
      ).body,
    );
    expect(diff.newText).toBe('web notes\n');
  });

  it('reverts a path in the repo asked for and leaves the same path in the other', async () => {
    const turn = await twoRepoTurn();
    await revert(t, turn.taskId, turn.runId, 'notes.txt', turn.web.id);
    expect(await readFile(path.join(web, 'notes.txt'), 'utf8')).toBe('start\n');
    expect(await readFile(path.join(turn.root, 'notes.txt'), 'utf8')).toBe('api notes\n');
    expect((await listFileReverts(t.db, [turn.runId])).map((r) => [r.position, r.path])).toEqual([
      [1, 'notes.txt'],
    ]);
    const after = await changeSet(t, turn.taskId);
    expect(tagged(after.entries).map(([repo, file]) => `${repo === turn.api.id}:${file}`)).toEqual([
      'true:notes.txt',
      'false:fresh.txt',
      'false:staged.txt',
    ]);
  });

  it('keeps one snapshot per root when a run is snapshotted again', async () => {
    const turn = await twoRepoTurn();
    const rows = async () =>
      (
        await t.db.query<{ position: number; ref: string; project_id: string }>(
          'SELECT position, ref, project_id FROM run_root_snapshots WHERE run_id = $1 ORDER BY position',
          [turn.runId],
        )
      ).rows;
    const before = await rows();
    expect(before.map((row) => row.project_id)).toEqual([turn.api.id, turn.web.id]);
    expect(before[1]?.ref).toBe(
      gitIn(web, 'rev-parse', `refs/spark-outpost/runs/${turn.runId}-1`).trim(),
    );
    await snapshotOtherRoots(t.db, turn.runId, [turn.root, web]);
    expect(await rows()).toEqual(before);
  });

  it('still reads a run recorded with only the single snapshot', async () => {
    const turn = await twoRepoTurn();
    await t.db.query('DELETE FROM run_root_snapshots WHERE run_id = $1', [turn.runId]);
    const set = await changeSet(t, turn.taskId);
    expect(tagged(set.entries)).toEqual([[turn.api.id, 'notes.txt', undefined]]);
  });

  it('refuses to revert a file in another repo that the user changed after the turn', async () => {
    const turn = await twoRepoTurn();
    await writeFile(path.join(web, 'notes.txt'), 'the user kept going\n');
    expect(await check(t, turn.taskId, turn.runId, 'notes.txt', turn.web.id)).toMatchObject({
      revertible: false,
      reason: expect.stringContaining('changed after this run'),
    });
    expect(await check(t, turn.taskId, turn.runId, 'notes.txt', turn.api.id)).toMatchObject({
      revertible: true,
    });
  });

  it('refuses to revert a file in a plain linked folder that the user changed after the turn', async () => {
    const plain = await realpath(await mkdtemp(path.join(os.tmpdir(), 'spark-plain-')));
    try {
      await writeFile(path.join(plain, 'plan.md'), 'first plan\n');
      const conversation = await createConversation(t.db, t.workspaceId, randomUUID());
      const first = (await createProject(t.db, t.workspaceId, api)).project;
      const second = (await createProject(t.db, t.workspaceId, plain)).project;
      await setConversationProjects(t.db, t.workspaceId, conversation.id, [first.id, second.id]);
      queue.push({
        write: { 'notes.txt': 'api notes\n' },
        writeAt: { [path.join(plain, 'plan.md')]: 'the agent’s plan\n' },
      });
      const runId = await runTurn(t, conversation.id);
      const turn = await runFacts(t, runId);
      expect(await check(t, turn.taskId, runId, 'plan.md', second.id)).toMatchObject({
        revertible: true,
      });
      await writeFile(path.join(plain, 'plan.md'), 'the user kept going\n');
      expect(await check(t, turn.taskId, runId, 'plan.md', second.id)).toMatchObject({
        revertible: false,
        reason: expect.stringContaining('changed after this run'),
      });
    } finally {
      await rm(plain, { recursive: true, force: true });
    }
  });

  it('keeps a file the user made between two turns out of both turns', async () => {
    const turn = await twoRepoTurn();
    queue.push({ write: { 'second.txt': 'second turn\n' } });
    await runTurn(t, turn.conversationId);
    const paths = (await changeSet(t, turn.taskId)).entries.map((entry) => [
      entry.repo,
      entry.runId === turn.runId ? 'first' : 'second',
      entry.listed.file.path,
    ]);
    expect(paths).not.toContainEqual(expect.arrayContaining(['later.txt']));
    expect(paths).toContainEqual([turn.web.id, 'first', 'notes.txt']);
  });
});
