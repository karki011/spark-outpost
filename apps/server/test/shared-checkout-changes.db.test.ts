import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AMBIGUOUS_REASON } from '../src/projects/run-attribution.ts';
import { runChanges } from '../src/projects/run-changes.ts';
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
  const runId = await runTurn(t, conversationId);
  return { runId, ...(await runFacts(t, runId)) };
}

async function overlap(laterRunId: string, earlierRunId: string): Promise<void> {
  await t.db.query(
    `UPDATE runs later SET created_at = earlier.created_at + interval '1 millisecond',
       started_at = earlier.started_at + interval '1 millisecond',
       finished_at = earlier.finished_at + interval '1 second'
     FROM runs earlier WHERE later.id = $1 AND earlier.id = $2`,
    [laterRunId, earlierRunId],
  );
}

const read = (root: string, name: string) => readFile(path.join(root, name), 'utf8');
const paths = (files: readonly { path: string }[]) => files.map((file) => file.path);

describe('two chats working in one checkout', { timeout: 60_000 }, () => {
  it('lists and reverts only the files the run wrote itself', async () => {
    const parent = await openChat(t, { root: repo });
    const thread = await openChat(t, { root: repo });
    const first = await turnIn(parent, {
      write: { 'notes.txt': 'parent notes\n' },
      unannounced: { 'thread.txt': 'thread work\n' },
    });
    const second = await turnIn(thread, { write: { 'thread.txt': 'thread work\n' } });
    expect(second.root).toBe(first.root);
    await overlap(second.runId, first.runId);

    const listed = await runChanges(t.db, t.workspaceId, first.runId);
    expect(paths(listed.files)).toEqual(['notes.txt']);
    expect(listed.revertible).toBe(true);
    expect(await runRevertCheck(t.db, t.workspaceId, first.runId)).toMatchObject({
      revertible: true,
      restore: [{ path: 'notes.txt', change: 'modified' }],
      skipped: [],
    });

    const done = await revertRun(t.db, t.workspaceId, first.runId);

    expect(paths(done.restored)).toEqual(['notes.txt']);
    expect(await read(first.root, 'notes.txt')).toBe('start\n');
    expect(await read(first.root, 'thread.txt')).toBe('thread work\n');
  });

  it('keeps every changed file when no other run overlapped', async () => {
    const parent = await openChat(t, { root: repo });
    const first = await turnIn(parent, {
      write: { 'notes.txt': 'parent notes\n' },
      unannounced: { 'thread.txt': 'thread work\n' },
    });

    const listed = await runChanges(t.db, t.workspaceId, first.runId);
    expect(paths(listed.files)).toEqual(['notes.txt', 'thread.txt']);
    const done = await revertRun(t.db, t.workspaceId, first.runId);

    expect(paths(done.restored)).toEqual(['notes.txt', 'thread.txt']);
  });

  it('refuses a whole-run revert when the run ran shell commands beside another chat', async () => {
    const parent = await openChat(t, { root: repo });
    const thread = await openChat(t, { root: repo });
    const first = await turnIn(parent, {
      write: { 'notes.txt': 'parent notes\n' },
      unannounced: { 'built.txt': 'from a command\n' },
      shell: true,
    });
    const second = await turnIn(thread, { write: { 'thread.txt': 'thread work\n' } });
    await overlap(second.runId, first.runId);

    const listed = await runChanges(t.db, t.workspaceId, first.runId);
    expect(paths(listed.files)).toEqual(['built.txt', 'notes.txt']);
    expect(listed).toMatchObject({ revertible: false, reason: AMBIGUOUS_REASON });
    expect(await runRevertCheck(t.db, t.workspaceId, first.runId)).toMatchObject({
      revertible: false,
      reason: AMBIGUOUS_REASON,
    });
    await expect(revertRun(t.db, t.workspaceId, first.runId)).rejects.toThrow(AMBIGUOUS_REASON);
    expect(await read(first.root, 'notes.txt')).toBe('parent notes\n');
  });

  it('refuses a whole-run revert when the other chat ran shell commands at the same time', async () => {
    const parent = await openChat(t, { root: repo });
    const thread = await openChat(t, { root: repo });
    const first = await turnIn(parent, { write: { 'notes.txt': 'parent notes\n' } });
    const second = await turnIn(thread, { write: { 'thread.txt': 'thread work\n' }, shell: true });
    await overlap(second.runId, first.runId);

    const listed = await runChanges(t.db, t.workspaceId, first.runId);
    expect(paths(listed.files)).toEqual(['notes.txt']);
    expect(listed).toMatchObject({ revertible: false, reason: AMBIGUOUS_REASON });
    await expect(revertRun(t.db, t.workspaceId, first.runId)).rejects.toThrow(AMBIGUOUS_REASON);
    expect(await read(first.root, 'notes.txt')).toBe('parent notes\n');
  });

  it('ignores runs that ended before it and earlier turns of its own chat', async () => {
    const parent = await openChat(t, { root: repo });
    const thread = await openChat(t, { root: repo });
    await turnIn(thread, { write: { 'thread.txt': 'thread work\n' } });
    const earlier = await turnIn(parent, { write: { 'notes.txt': 'parent notes\n' } });
    const later = await turnIn(parent, { unannounced: { 'later.txt': 'unrecorded\n' } });
    await t.db.query(`UPDATE runs SET status = 'running', finished_at = NULL WHERE id = $1`, [
      earlier.runId,
    ]);

    const listed = await runChanges(t.db, t.workspaceId, later.runId);
    expect(paths(listed.files)).toEqual(['later.txt']);
    expect(listed.revertible).toBe(true);
  });
});
