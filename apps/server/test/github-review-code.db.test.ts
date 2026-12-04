import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkReviews } from '../src/github-inbox/review/runner.ts';
import { saveReviewSettings } from '../src/github-inbox/review/settings.ts';
import { getReview } from '../src/github-inbox/review/views.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { newSpark, useWorkflowsDir } from './crew-workflow-support.ts';
import { addPull, reviewWorld, type ReviewWorld } from './github-review-support.ts';
import { git, write } from './ship-support.ts';
import { eventually } from './support.ts';
import { connectAgents, startTurnWorker } from './turn-worker.ts';

let world: ReviewWorld;
let dropWorkflows: () => Promise<void>;
let harness: Worker | null = null;

beforeEach(async () => {
  dropWorkflows = await useWorkflowsDir();
  world = await reviewWorld(null);
  await connectAgents(world.t);
});

afterEach(async () => {
  await harness?.stop();
  harness = null;
  await world.close();
  await dropWorkflows();
});

async function pushPullHead(number: number): Promise<{ root: string; head: string }> {
  const root = join(world.base, 'widgets');
  git(root, 'checkout', '-q', '-b', 'their-work');
  await write(root, 'notes.txt', `from pull request ${number}, ${Date.now()}-${Math.random()}\n`);
  git(root, 'add', 'notes.txt');
  git(root, 'commit', '-qm', 'pull request work');
  const head = git(root, 'rev-parse', 'HEAD');
  git(
    root,
    'push',
    '-q',
    join(world.base, 'widgets-remote.git'),
    `+${head}:refs/pull/${number}/head`,
  );
  git(root, 'checkout', '-q', 'main');
  git(root, 'branch', '-q', '-D', 'their-work');
  return { root, head };
}

const exists = (target: string) =>
  access(target).then(
    () => true,
    () => false,
  );

describe('a review of a pull request in a linked project', () => {
  it('runs in a read-only checkout of the head, then removes it and leaves the project alone', async () => {
    const pip = await newSpark(world.t, 'Pip', { provider: 'claude' });
    await saveReviewSettings(world.t.db, world.t.workspaceId, world.deps.store, {
      reviewer: { kind: 'spark', id: pip.id },
      autoReview: true,
      mayPost: false,
      mayApprove: false,
    });
    const { root, head } = await pushPullHead(1);
    addPull(world, 1, { body: 'Small fix. #cwd', sha: head });
    harness = startTurnWorker(world.t);

    await checkReviews(world.deps);
    world.clock.now += 3 * 60_000;
    await checkReviews(world.deps);

    const { rows } = await world.t.db.query<{ id: string }>('SELECT id FROM github_reviews');
    const done = await eventually(async () => {
      const review = await getReview(world.t.db, world.t.workspaceId, rows[0]!.id);
      return review && review.state !== 'queued' && review.state !== 'running' ? review : null;
    }, 60_000);

    expect(done).toMatchObject({ state: 'done', error: null });
    const folder = /cwd=(\S+)/.exec(done.body ?? '')?.[1] ?? '';
    expect(folder).toContain(join(root, '.spark', 'worktrees', 'pr-'));
    const child = await world.t.db.query<{ mode: string; prompt: string }>(
      `SELECT r.mode, r.prompt FROM runs r JOIN workflow_runs w ON r.parent_run_id = w.run_id
       WHERE w.kind = 'review'`,
    );
    expect(child.rows[0]!.mode).toBe('ask');
    expect(child.rows[0]!.prompt).toContain(head.slice(0, 12));
    expect(child.rows[0]!.prompt).not.toContain('no project folder');

    await eventually(async () => ((await exists(folder)) ? null : true), 30_000);
    const left = await world.t.db.query(
      'SELECT 1 FROM workflow_runs WHERE checkout_path IS NOT NULL',
    );
    expect(left.rowCount).toBe(0);
    expect(git(root, 'symbolic-ref', '--short', 'HEAD')).toBe('main');
    expect(git(root, 'status', '--porcelain')).toBe('');
    expect(git(root, 'for-each-ref', 'refs/spark-outpost/pr-checkouts/')).toBe('');
  }, 120_000);

  it('reads the reviewed commit when the pull request moved on, and only the diff when that commit is gone', async () => {
    const pip = await newSpark(world.t, 'Pip', { provider: 'claude' });
    await saveReviewSettings(world.t.db, world.t.workspaceId, world.deps.store, {
      reviewer: { kind: 'spark', id: pip.id },
      autoReview: true,
      mayPost: false,
      mayApprove: false,
    });
    const reviewed = await pushPullHead(1);
    const later = await pushPullHead(1);
    expect(later.head).not.toBe(reviewed.head);
    addPull(world, 1, { body: 'Small fix. #cwd', sha: reviewed.head });
    addPull(world, 2, { body: 'Other fix. #cwd', sha: 'c'.repeat(40) });
    await pushPullHead(2);
    harness = startTurnWorker(world.t);

    await checkReviews(world.deps);
    world.clock.now += 3 * 60_000;
    await checkReviews(world.deps);

    const prompts = await eventually(async () => {
      const { rows } = await world.t.db.query<{ pull_id: string; mode: string; prompt: string }>(
        `SELECT w.pull_id, r.mode, r.prompt FROM runs r
         JOIN workflow_runs w ON r.parent_run_id = w.run_id
         WHERE w.kind = 'review' AND r.status = 'succeeded' ORDER BY w.pull_id`,
      );
      return rows.length === 2 ? rows : null;
    }, 90_000);

    expect(prompts[0]).toMatchObject({ pull_id: 'acme/widgets#1', mode: 'ask' });
    expect(prompts[0]!.prompt).toContain(reviewed.head.slice(0, 12));
    expect(prompts[0]!.prompt).not.toContain(later.head.slice(0, 12));
    expect(prompts[1]).toMatchObject({ pull_id: 'acme/widgets#2', mode: 'chat' });
    expect(prompts[1]!.prompt).toContain('no project folder');
  }, 150_000);
});
