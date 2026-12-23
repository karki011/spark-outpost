import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLACE_STEPS } from '@spark-outpost/contracts';
import { primaryChatWorktree } from '../src/persistence/chat-worktrees.ts';
import { getConversationDetail } from '../src/persistence/conversations.ts';
import { getRun } from '../src/persistence/runs.ts';
import { releaseConversation } from '../src/projects/chat-worktree-cleanup.ts';
import { saveDependencyFailure } from '../src/projects/dependency-failure.ts';
import { dependencyJobs, markUnfinishedDependencies } from '../src/projects/dependency-jobs.ts';
import { pendingDir } from '../src/projects/dependency-lock.ts';
import type { DepsOptions, DepsPrep } from '../src/projects/worktree-deps.ts';
import { stopRun } from '../src/workflow/stop-run.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';
import { auditOf, driveToEnd, gitRepo, openChat, removeRepo, sendMessage } from './turn-support.ts';
import { connectAgents, startTurnWorker } from './turn-worker.ts';

const BUILD = 'Fix the typo in the README heading. #build';
const prepared: DepsPrep = {
  method: 'offline_install',
  durationMs: 1,
  note: null,
  folders: 0,
  lockfileMatched: true,
  stale: false,
};

const failed: DepsPrep = {
  ...prepared,
  method: 'skipped',
  lockfileMatched: false,
  stale: true,
  note: 'Dependencies in this chat’s copy are out of date and installing them failed: offline.',
};

let t: TestDb;
let root: string;
let worker: Worker;
let calls: DepsOptions[];
let release: (prep: DepsPrep) => void;

const prepare = (_main: string, _copy: string, options: DepsOptions) =>
  new Promise<DepsPrep | null>((resolve) => {
    calls.push(options);
    release = resolve;
    options.signal?.addEventListener('abort', () => resolve(null));
  });

const newWorker = () => startTurnWorker(t, { dependencies: dependencyJobs({ prepare }) });

function commit(...args: string[]) {
  const git = (...rest: string[]) =>
    execFileSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', ...rest]);
  git('add', '.');
  git('commit', '-qm', ...args);
}

async function lockfileDiffers() {
  await writeFile(join(root, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n# local edit\n");
}

const steps = async (conversationId: string, runId: string) =>
  (await getConversationDetail(t.db, conversationId))!.activity[runId] ?? [];

const stepNames = async (conversationId: string, runId: string) =>
  (await steps(conversationId, runId)).map((step) => step.name);

const marker = async (conversationId: string) =>
  (await pendingDir((await primaryChatWorktree(t.db, conversationId))!.path))!;

async function send(text = BUILD, chat?: string) {
  const conversationId = chat ?? (await openChat(t, { root, level: 'hands-off' }));
  const runId = await sendMessage(t, conversationId, text, { permission: 'do' });
  return { conversationId, runId };
}

const depsAudit = async (runId: string) =>
  (await auditOf(t, runId)).filter((entry) => entry.method === 'deps/prepare');

const promptText = async (runId: string) =>
  JSON.stringify((await auditOf(t, runId)).filter((entry) => entry.method === 'session/prompt'));

beforeEach(async () => {
  t = await createTestDb({ workPlace: 'worktree' });
  root = await gitRepo();
  await writeFile(join(root, 'package.json'), '{"name":"app","packageManager":"pnpm@10.0.0"}');
  await writeFile(join(root, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
  await writeFile(join(root, '.gitignore'), 'node_modules\n');
  commit('app');
  await connectAgents(t);
  calls = [];
  worker = newWorker();
});

afterEach(async () => {
  await worker.stop();
  await t.cleanup();
  await removeRepo(root);
});

describe('the first prompt in a new worktree', { timeout: 60_000 }, () => {
  it('reaches the agent while dependencies are still being prepared, and says so to both', async () => {
    const { conversationId, runId } = await send();
    const { run } = await driveToEnd(t, conversationId, runId);
    expect(run.status).toBe('succeeded');
    expect(calls).toHaveLength(1);
    expect(existsSync(await marker(conversationId))).toBe(true);
    expect(await promptText(runId)).toContain('still preparing this worktree’s dependencies');
    const shown = await steps(conversationId, runId);
    expect(shown.filter((step) => !step.done)).toEqual([]);
    expect(shown.map((step) => step.name)).toEqual(
      expect.arrayContaining([PLACE_STEPS.worktree, PLACE_STEPS.background]),
    );
    expect(await depsAudit(runId)).toEqual([]);
    release(prepared);
    await vi.waitFor(async () => expect(await depsAudit(runId)).toHaveLength(1));
    expect((await depsAudit(runId))[0]!.payload).toMatchObject({
      method: 'offline_install',
      outcome: 'prepared',
    });
    expect(existsSync(await marker(conversationId))).toBe(false);
    const again = await send(`${BUILD} #again`, conversationId);
    await driveToEnd(t, conversationId, again.runId);
    expect(calls).toHaveLength(1);
    expect(await promptText(again.runId)).not.toContain('still preparing this worktree');
  });

  it('waits when the lockfile differs, with the step open until it is done', async () => {
    await lockfileDiffers();
    const { conversationId, runId } = await send();
    await vi.waitFor(() => expect(calls).toHaveLength(1), { timeout: 20_000 });
    await vi.waitFor(async () =>
      expect(await steps(conversationId, runId)).toContainEqual(
        expect.objectContaining({ name: PLACE_STEPS.dependencies, done: false }),
      ),
    );
    expect(await promptText(runId)).toBe('[]');
    release({ ...prepared, method: 'install', lockfileMatched: false, durationMs: 4_000 });
    const { run } = await driveToEnd(t, conversationId, runId);
    expect(run.status).toBe('succeeded');
    const shown = await steps(conversationId, runId);
    expect(shown.filter((step) => !step.done)).toEqual([]);
    expect(shown.map((step) => step.name)).toContainEqual(
      expect.stringContaining('Dependencies were installed to match this copy’s lockfile (4 s).'),
    );
    expect(await promptText(runId)).not.toContain('still preparing this worktree');
    expect(await depsAudit(runId)).toHaveLength(1);
  });

  it.each(['added', 'removed'])(
    'waits when the chat’s branch has the lockfile %s',
    async (change) => {
      if (change === 'removed') {
        await rm(join(root, 'pnpm-lock.yaml'));
        commit('no lockfile');
        await lockfileDiffers();
      } else {
        await rm(join(root, 'pnpm-lock.yaml'));
      }
      const { conversationId, runId } = await send();
      await vi.waitFor(() => expect(calls).toHaveLength(1), { timeout: 20_000 });
      await vi.waitFor(async () =>
        expect(await steps(conversationId, runId)).toContainEqual(
          expect.objectContaining({ name: PLACE_STEPS.dependencies, done: false }),
        ),
      );
      expect(await promptText(runId)).toBe('[]');
      release(prepared);
      expect((await driveToEnd(t, conversationId, runId)).run.status).toBe('succeeded');
    },
  );

  it('waits, and says why, on the message after one whose lock was refused', async () => {
    const { conversationId, runId } = await send();
    await vi.waitFor(() => expect(calls).toHaveLength(1), { timeout: 20_000 });
    release(prepared);
    await driveToEnd(t, conversationId, runId);
    const pending = await marker(conversationId);
    await mkdir(pending, { recursive: true });
    await saveDependencyFailure(pending, failed);

    const again = await send(BUILD, conversationId);
    await vi.waitFor(() => expect(calls).toHaveLength(2), { timeout: 20_000 });
    expect(await promptText(again.runId)).toBe('[]');
    release(failed);
    await driveToEnd(t, conversationId, again.runId);
    expect(await stepNames(conversationId, again.runId)).toContainEqual(
      expect.stringContaining(failed.note!),
    );
  });

  it('waits when git does not ignore node_modules, so the install is not the agent’s change', async () => {
    await writeFile(join(root, '.gitignore'), 'dist\n');
    commit('no ignore');
    const { conversationId, runId } = await send();
    await vi.waitFor(() => expect(calls).toHaveLength(1), { timeout: 20_000 });
    expect(await promptText(runId)).toBe('[]');
    release(prepared);
    expect((await driveToEnd(t, conversationId, runId)).run.status).toBe('succeeded');
  });

  it('goes on with the failure in the chat when installing them failed', async () => {
    await lockfileDiffers();
    const { conversationId, runId } = await send();
    await vi.waitFor(() => expect(calls).toHaveLength(1), { timeout: 20_000 });
    const note = 'Dependencies in this chat’s copy are out of date and installing them failed.';
    release({ ...prepared, method: 'skipped', lockfileMatched: false, stale: true, note });
    expect((await driveToEnd(t, conversationId, runId)).run.status).toBe('succeeded');
    expect((await steps(conversationId, runId)).map((step) => step.name)).toContainEqual(
      expect.stringContaining(note),
    );
  });

  it('ends at once on Stop while it waits, and the next message prepares again', async () => {
    await lockfileDiffers();
    const { conversationId, runId } = await send();
    await vi.waitFor(() => expect(calls).toHaveLength(1), { timeout: 20_000 });
    await stopRun(t.db, runId);
    const run = await eventually(async () => {
      const current = await getRun(t.db, runId);
      return current?.finishedAt ? current : null;
    });
    expect(run.status).toBe('cancelled');
    expect(calls[0]!.signal?.aborted).toBe(true);
    expect(existsSync(await marker(conversationId))).toBe(true);
    expect(await promptText(runId)).toBe('[]');
    const { rows } = await t.db.query<{ type: string }>(
      `SELECT type FROM run_events WHERE run_id = $1 AND payload->>'stepName' = $2 ORDER BY seq`,
      [runId, PLACE_STEPS.dependencies],
    );
    expect(rows.map((row) => row.type)).toEqual(['STEP_STARTED', 'STEP_FINISHED']);
    const next = await send(`${BUILD} #again`, conversationId);
    await vi.waitFor(() => expect(calls).toHaveLength(2), { timeout: 20_000 });
    expect(await promptText(next.runId)).toBe('[]');
    release({ ...prepared, method: 'install', lockfileMatched: false });
    expect((await driveToEnd(t, conversationId, next.runId)).run.status).toBe('succeeded');
  });

  it('ends as stopped by a quit while it waits', async () => {
    await lockfileDiffers();
    const { runId } = await send();
    await vi.waitFor(() => expect(calls).toHaveLength(1), { timeout: 20_000 });
    await worker.stop();
    expect((await getRun(t.db, runId))?.status).toBe('cancelled');
    expect(await promptText(runId)).toBe('[]');
  });

  it('prepares again after a restart in the middle, without a new message', async () => {
    const { conversationId, runId } = await send();
    await driveToEnd(t, conversationId, runId);
    await worker.stop();
    expect(calls[0]!.signal?.aborted).toBe(true);
    expect(existsSync(await marker(conversationId))).toBe(true);
    worker = newWorker();
    await vi.waitFor(() => expect(calls).toHaveLength(2), { timeout: 20_000 });
    release(prepared);
    const pending = await marker(conversationId);
    await vi.waitFor(() => expect(existsSync(pending)).toBe(false));
  });

  it('records a failed install resumed after a restart and tells the next message once', async () => {
    await lockfileDiffers();
    const { conversationId, runId } = await send();
    await vi.waitFor(() => expect(calls).toHaveLength(1), { timeout: 20_000 });
    await worker.stop();
    worker = newWorker();
    await vi.waitFor(() => expect(calls).toHaveLength(2), { timeout: 20_000 });
    release(failed);
    await vi.waitFor(async () => expect(await depsAudit(runId)).toHaveLength(1));
    expect((await depsAudit(runId))[0]!.payload).toMatchObject({
      outcome: 'out_of_date',
      note: failed.note,
    });
    const next = await send(`${BUILD} #again`, conversationId);
    expect((await driveToEnd(t, conversationId, next.runId)).run.status).toBe('succeeded');
    expect(calls).toHaveLength(2);
    expect(await stepNames(conversationId, next.runId)).toContainEqual(
      expect.stringContaining(failed.note!),
    );
    expect(await depsAudit(next.runId)).toHaveLength(1);
    const last = await send(`${BUILD} #last`, conversationId);
    await driveToEnd(t, conversationId, last.runId);
    expect(await stepNames(conversationId, last.runId)).not.toContainEqual(
      expect.stringContaining(failed.note!),
    );
  });

  it('names the install command to a message that waits for a job resumed after a restart', async () => {
    await lockfileDiffers();
    const { conversationId } = await send();
    await vi.waitFor(() => expect(calls).toHaveLength(1), { timeout: 20_000 });
    await worker.stop();
    worker = newWorker();
    await vi.waitFor(() => expect(calls).toHaveLength(2), { timeout: 20_000 });
    calls[1]!.onInstall?.('pnpm install --frozen-lockfile');
    const next = await send(`${BUILD} #again`, conversationId);
    await vi.waitFor(
      async () =>
        expect(await stepNames(conversationId, next.runId)).toContainEqual(
          expect.stringContaining('pnpm install --frozen-lockfile'),
        ),
      { timeout: 20_000 },
    );
    release(prepared);
    expect((await driveToEnd(t, conversationId, next.runId)).run.status).toBe('succeeded');
    expect(calls).toHaveLength(2);
  });

  it('tells a waiting message when the job of another process failed', async () => {
    await lockfileDiffers();
    const { conversationId, runId } = await send();
    await vi.waitFor(() => expect(calls).toHaveLength(1), { timeout: 20_000 });
    await stopRun(t.db, runId);
    await driveToEnd(t, conversationId, runId);
    const copy = (await primaryChatWorktree(t.db, conversationId))!.path;
    const other = dependencyJobs({ prepare });
    void other.start(conversationId, { main: root, copy });
    await vi.waitFor(() => expect(calls).toHaveLength(2), { timeout: 20_000 });
    const next = await send(`${BUILD} #again`, conversationId);
    await vi.waitFor(
      async () =>
        expect(await steps(conversationId, next.runId)).toContainEqual(
          expect.objectContaining({ name: PLACE_STEPS.dependencies, done: false }),
        ),
      { timeout: 20_000 },
    );
    release(failed);
    expect((await driveToEnd(t, conversationId, next.runId)).run.status).toBe('succeeded');
    expect(calls).toHaveLength(2);
    expect(await stepNames(conversationId, next.runId)).toContainEqual(
      expect.stringContaining(failed.note!),
    );
    expect(await depsAudit(next.runId)).toHaveLength(1);
  });

  it('tells the agent about a job another process started under the chat’s id', async () => {
    const { conversationId, runId } = await send();
    await driveToEnd(t, conversationId, runId);
    release(prepared);
    await vi.waitFor(async () => expect(await depsAudit(runId)).toHaveLength(1));
    const copy = (await primaryChatWorktree(t.db, conversationId))!.path;
    await markUnfinishedDependencies(copy);
    const other = dependencyJobs({ prepare });
    const work = other.start(conversationId, { main: root, copy });
    await vi.waitFor(() => expect(calls).toHaveLength(2), { timeout: 20_000 });
    const next = await send(`${BUILD} #again`, conversationId);
    expect((await driveToEnd(t, conversationId, next.runId)).run.status).toBe('succeeded');
    expect(await promptText(next.runId)).toContain('still preparing this worktree’s dependencies');
    expect(await promptText(next.runId)).toContain('still missing after 5 minutes');
    expect(calls).toHaveLength(2);
    release(prepared);
    expect((await work).outcome).toBe('prepared');
  });

  it('stops preparing when the chat’s worktree is removed', async () => {
    const { conversationId, runId } = await send();
    await driveToEnd(t, conversationId, runId);
    const { path } = (await primaryChatWorktree(t.db, conversationId))!;
    await mkdir(join(path, 'node_modules'), { recursive: true });
    await releaseConversation(t.db, conversationId, 'deleted');
    expect(calls[0]!.signal?.aborted).toBe(true);
    expect(existsSync(path)).toBe(false);
  });
});
