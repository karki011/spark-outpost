import { access, chmod, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { unnotedReverts } from '../src/persistence/file-reverts.ts';
import { revertRun, runRevertCheck } from '../src/projects/run-revert.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { runFacts, runTurn, scriptedAgent, type Ops } from './file-revert-support.ts';
import { createTestDb, type TestDb } from './support.ts';
import { gitRepo, openChat, removeRepo } from './turn-support.ts';
import { connectAgents, startTurnWorker } from './turn-worker.ts';

let t: TestDb;
let repo: string;
let worker: Worker;
let queue: Ops[];

const exists = (target: string) =>
  access(target).then(
    () => true,
    () => false,
  );

beforeEach(async () => {
  t = await createTestDb();
  repo = await gitRepo();
  queue = [];
  await connectAgents(t);
  const agent = scriptedAgent(queue);
  worker = startTurnWorker(t, { providers: new Map([[agent.name, agent]]) });
});

afterEach(async () => {
  await worker.stop();
  await t.cleanup();
  await removeRepo(repo);
});

async function turnIn(conversationId: string, ops: Ops) {
  queue.push(ops);
  const runId = await runTurn(t, conversationId, ops.fail ? 'failed' : 'succeeded');
  return { runId, ...(await runFacts(t, runId)) };
}

const read = (root: string, name: string) => readFile(path.join(root, name), 'utf8');

describe('reverting a whole run in git', { timeout: 60_000 }, () => {
  it('restores every file of a run nothing touched since', async () => {
    const conversationId = await openChat(t, { root: repo });
    const { runId, root } = await turnIn(conversationId, {
      write: { 'notes.txt': 'agent notes\n', 'new.txt': 'new\n' },
    });

    expect(await runRevertCheck(t.db, t.workspaceId, runId)).toMatchObject({
      revertible: true,
      restore: [
        { path: 'new.txt', change: 'added' },
        { path: 'notes.txt', change: 'modified' },
      ],
      skipped: [],
    });
    const done = await revertRun(t.db, t.workspaceId, runId);

    expect(done.skipped).toEqual([]);
    expect(done.restored.map((file) => file.path)).toEqual(['new.txt', 'notes.txt']);
    expect(await read(root, 'notes.txt')).toBe('start\n');
    expect(await exists(path.join(root, 'new.txt'))).toBe(false);
    expect((await unnotedReverts(t.db, conversationId)).map((r) => r.path)).toEqual([
      'new.txt',
      'notes.txt',
    ]);
  });

  it('skips a run file the user changed later and leaves files the run never touched', async () => {
    const conversationId = await openChat(t, { root: repo });
    const { runId, root } = await turnIn(conversationId, {
      write: { 'notes.txt': 'agent notes\n', 'new.txt': 'new\n' },
    });
    await writeFile(path.join(root, 'notes.txt'), 'my own edit\n');
    await writeFile(path.join(root, 'mine.txt'), 'only mine\n');

    expect(await runRevertCheck(t.db, t.workspaceId, runId)).toMatchObject({
      revertible: true,
      restore: [{ path: 'new.txt', change: 'added' }],
      skipped: [{ path: 'notes.txt', change: 'modified' }],
    });
    const done = await revertRun(t.db, t.workspaceId, runId);

    expect(done.restored).toEqual([{ path: 'new.txt', change: 'added' }]);
    expect(done.skipped).toEqual([{ path: 'notes.txt', change: 'modified' }]);
    expect(await exists(path.join(root, 'new.txt'))).toBe(false);
    expect(await read(root, 'notes.txt')).toBe('my own edit\n');
    expect(await read(root, 'mine.txt')).toBe('only mine\n');
    expect((await unnotedReverts(t.db, conversationId)).map((r) => [r.path, r.skipped])).toEqual([
      ['new.txt', false],
      ['notes.txt', true],
    ]);
  });

  it('keeps later edits after a run that failed part way', async () => {
    const conversationId = await openChat(t, { root: repo });
    const { runId, root } = await turnIn(conversationId, {
      write: { 'notes.txt': 'agent notes\n', 'new.txt': 'new\n' },
      fail: 'The agent stopped.',
    });
    await writeFile(path.join(root, 'notes.txt'), 'my own edit\n');
    await writeFile(path.join(root, 'mine.txt'), 'only mine\n');

    const done = await revertRun(t.db, t.workspaceId, runId);

    expect(done.restored).toEqual([{ path: 'new.txt', change: 'added' }]);
    expect(done.skipped).toEqual([{ path: 'notes.txt', change: 'modified' }]);
    expect(await read(root, 'notes.txt')).toBe('my own edit\n');
    expect(await read(root, 'mine.txt')).toBe('only mine\n');
  });

  it('refuses when Spark has no record of where the run ended', async () => {
    const conversationId = await openChat(t, { root: repo });
    const { runId, root } = await turnIn(conversationId, {
      write: { 'notes.txt': 'agent notes\n' },
    });
    await t.db.query('UPDATE runs SET snapshot_end_ref = NULL WHERE id = $1', [runId]);
    await writeFile(path.join(root, 'mine.txt'), 'only mine\n');

    const check = await runRevertCheck(t.db, t.workspaceId, runId);
    expect(check).toMatchObject({ revertible: false, restore: [], skipped: [] });
    expect(check.reason).toMatch(/did not record where this run ended/);
    await expect(revertRun(t.db, t.workspaceId, runId)).rejects.toThrow(/did not record/);
    expect(await read(root, 'notes.txt')).toBe('agent notes\n');
    expect(await read(root, 'mine.txt')).toBe('only mine\n');
  });

  it('leaves a later run’s files and skips a run file the later run changed', async () => {
    const conversationId = await openChat(t, { root: repo });
    const first = await turnIn(conversationId, {
      write: { 'notes.txt': 'agent notes\n', 'shared.txt': 'first\n' },
    });
    await turnIn(conversationId, { write: { 'later.txt': 'later\n', 'shared.txt': 'second\n' } });

    const done = await revertRun(t.db, t.workspaceId, first.runId);

    expect(done.restored).toEqual([{ path: 'notes.txt', change: 'modified' }]);
    expect(done.skipped).toEqual([{ path: 'shared.txt', change: 'added' }]);
    expect(await read(first.root, 'notes.txt')).toBe('start\n');
    expect(await read(first.root, 'shared.txt')).toBe('second\n');
    expect(await read(first.root, 'later.txt')).toBe('later\n');
  });

  it('changes nothing and says why when every file changed after the run', async () => {
    const conversationId = await openChat(t, { root: repo });
    const { runId, root } = await turnIn(conversationId, {
      write: { 'notes.txt': 'agent notes\n' },
    });
    await writeFile(path.join(root, 'notes.txt'), 'my own edit\n');

    const check = await runRevertCheck(t.db, t.workspaceId, runId);
    expect(check).toMatchObject({
      revertible: false,
      restore: [],
      skipped: [{ path: 'notes.txt', change: 'modified' }],
    });
    expect(check.reason).toMatch(/changed again after it/);
    await expect(revertRun(t.db, t.workspaceId, runId)).rejects.toThrow(/changed again after it/);
    expect(await read(root, 'notes.txt')).toBe('my own edit\n');
    const { rows } = await t.db.query<{ reverted_at: Date | null }>(
      'SELECT reverted_at FROM runs WHERE id = $1',
      [runId],
    );
    expect(rows[0]?.reverted_at).toBeNull();
  });

  it('restores a file whose mode alone the run changed', async () => {
    const conversationId = await openChat(t, { root: repo });
    const { runId, root } = await turnIn(conversationId, { chmod: { 'notes.txt': 0o755 } });

    expect(await runRevertCheck(t.db, t.workspaceId, runId)).toMatchObject({
      revertible: true,
      restore: [{ path: 'notes.txt', change: 'modified' }],
    });
    await revertRun(t.db, t.workspaceId, runId);

    expect((await stat(path.join(root, 'notes.txt'))).mode & 0o111).toBe(0);
  });

  it('skips a run file whose mode the user changed later', async () => {
    const conversationId = await openChat(t, { root: repo });
    const { runId, root } = await turnIn(conversationId, {
      write: { 'notes.txt': 'agent notes\n', 'new.txt': 'new\n' },
    });
    await chmod(path.join(root, 'notes.txt'), 0o755);

    expect(await runRevertCheck(t.db, t.workspaceId, runId)).toMatchObject({
      restore: [{ path: 'new.txt', change: 'added' }],
      skipped: [{ path: 'notes.txt', change: 'modified' }],
    });
  });
});

describe('reverting a whole run outside git', { timeout: 60_000 }, () => {
  let folder: string;

  beforeEach(async () => {
    folder = await realpath(await mkdtemp(path.join(tmpdir(), 'spark-run-revert-plain-')));
    await writeFile(path.join(folder, 'notes.txt'), 'draft\n');
    await writeFile(path.join(folder, 'other.txt'), 'other\n');
  });

  afterEach(() => rm(folder, { recursive: true, force: true }));

  it('restores the run’s own backups and skips one changed since', async () => {
    const conversationId = await openChat(t, { root: folder });
    const { runId } = await turnIn(conversationId, {
      write: { 'notes.txt': 'final\n', 'new.txt': 'added\n' },
    });
    await writeFile(path.join(folder, 'notes.txt'), 'my own edit\n');
    await writeFile(path.join(folder, 'other.txt'), 'mine\n');

    const done = await revertRun(t.db, t.workspaceId, runId);

    expect(done.restored).toEqual([{ path: 'new.txt', change: 'added' }]);
    expect(done.skipped).toEqual([{ path: 'notes.txt', change: 'modified' }]);
    expect(await exists(path.join(folder, 'new.txt'))).toBe(false);
    expect(await read(folder, 'notes.txt')).toBe('my own edit\n');
    expect(await read(folder, 'other.txt')).toBe('mine\n');
  });

  it('keeps later edits after a run that failed part way', async () => {
    const conversationId = await openChat(t, { root: folder });
    const { runId } = await turnIn(conversationId, {
      write: { 'notes.txt': 'final\n', 'new.txt': 'added\n' },
      fail: 'The agent stopped.',
    });
    await writeFile(path.join(folder, 'notes.txt'), 'my own edit\n');

    const done = await revertRun(t.db, t.workspaceId, runId);

    expect(done.restored).toEqual([{ path: 'new.txt', change: 'added' }]);
    expect(done.skipped).toEqual([{ path: 'notes.txt', change: 'modified' }]);
    expect(await read(folder, 'notes.txt')).toBe('my own edit\n');
  });

  it('restores every backup of a run nothing touched since', async () => {
    const conversationId = await openChat(t, { root: folder });
    const { runId } = await turnIn(conversationId, {
      write: { 'notes.txt': 'final\n', 'new.txt': 'added\n' },
    });

    const done = await revertRun(t.db, t.workspaceId, runId);

    expect(done.skipped).toEqual([]);
    expect(await read(folder, 'notes.txt')).toBe('draft\n');
    expect(await exists(path.join(folder, 'new.txt'))).toBe(false);
  });
});
