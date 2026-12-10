import { rename } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { removeRunCheckout, reviewPlaceLine } from '../src/crew-flows/pr-checkout.ts';
import { NOT_LINKED_NOTE, placeReview } from '../src/crew-flows/review-place.ts';
import { repoLookupsSettled } from '../src/projects/repo-identity.ts';
import { saveReviewSettings } from '../src/github-inbox/review/settings.ts';
import { getReview } from '../src/github-inbox/review/views.ts';
import { newSpark, useWorkflowsDir } from './crew-workflow-support.ts';
import {
  addPull,
  reviewWorld,
  send,
  startedReview,
  type ReviewWorld,
} from './github-review-support.ts';
import { REMOTE_URL, git, repoWithRemote, write } from './ship-support.ts';

let world: ReviewWorld;
let dropWorkflows: () => Promise<void>;

beforeEach(async () => {
  dropWorkflows = await useWorkflowsDir();
  world = await reviewWorld();
  const pip = await newSpark(world.t, 'Pip');
  await saveReviewSettings(world.t.db, world.t.workspaceId, world.deps.store, {
    reviewer: { kind: 'spark', id: pip.id },
    defaultLevel: 'off',
    repos: [],
  });
});

afterEach(async () => {
  await repoLookupsSettled();
  await world.close();
  await dropWorkflows();
});

const widgets = () => join(world.base, 'widgets');

async function pushPullHead(root: string, number: number): Promise<string> {
  git(root, 'checkout', '-q', '-b', 'their-work');
  await write(root, 'notes.txt', `pull request ${number}\n`);
  git(root, 'commit', '-qam', 'pull request work');
  const head = git(root, 'rev-parse', 'HEAD');
  git(
    root,
    'push',
    '-q',
    join(world.base, 'widgets-remote.git'),
    `+${head}:refs/pull/${number}/head`,
  );
  git(root, 'checkout', '-q', 'main');
  return head;
}

async function place(number = 1) {
  const started = await startedReview(world, number);
  const head = (await getReview(world.t.db, world.t.workspaceId, started.id))!.headSha;
  const placed = await placeReview({
    db: world.t.db,
    workspaceId: world.t.workspaceId,
    workflowRunId: started.workflowRunId,
    pullId: `acme/widgets#${number}`,
    head,
  });
  const review = await getReview(world.t.db, world.t.workspaceId, started.id);
  return { placed, note: review!.folderNote, workflowRunId: started.workflowRunId };
}

describe('where a review of a linked repository runs', () => {
  it('checks out the pull request from the linked folder', async () => {
    addPull(world, 1, { sha: await pushPullHead(widgets(), 1) });
    const { placed, note, workflowRunId } = await place();
    expect(placed).toMatchObject({ kind: 'checkout', replaces: widgets() });
    expect(note).toBeNull();
    await removeRunCheckout(world.t.db, workflowRunId);
  });

  it('fetches through the clone’s own remote when it is not named origin', async () => {
    addPull(world, 1, { sha: await pushPullHead(widgets(), 1) });
    git(widgets(), 'remote', 'rename', 'origin', 'upstream');
    const { placed, workflowRunId } = await place();
    expect(placed).toMatchObject({ kind: 'checkout', replaces: widgets() });
    await removeRunCheckout(world.t.db, workflowRunId);
  });

  it('says the linked folder is missing, without a checkout', async () => {
    addPull(world, 1, { sha: await pushPullHead(widgets(), 1) });
    await rename(widgets(), join(world.base, 'moved'));
    const { placed, note } = await place();
    expect(placed.kind).toBe('missing');
    expect(note).toMatch(/^Linked at .*widgets · folder missing/);
    expect(reviewPlaceLine(placed)).toContain('that folder is missing, so there is no checkout');
  });

  it('names the folder it used when two clones are linked', async () => {
    const head = await pushPullHead(widgets(), 1);
    const second = await repoWithRemote(world.base, 'widgets-copy');
    git(second.root, 'remote', 'set-url', 'origin', REMOTE_URL);
    git(
      second.root,
      'config',
      `url.${join(world.base, 'widgets-remote.git')}.insteadOf`,
      REMOTE_URL,
    );
    await send(world, 'post', '/api/projects', { rootPath: second.root }).expect(201);
    await world.t.db.query(
      `UPDATE projects SET created_at = now() - interval '1 day' WHERE root_path = $1`,
      [widgets()],
    );
    addPull(world, 1, { sha: head });
    const { placed, note, workflowRunId } = await place();
    expect(placed.kind).toBe('checkout');
    expect(note).toContain('widgets-copy, one of 2 linked folders');
    await removeRunCheckout(world.t.db, workflowRunId);
  });

  it('uses the clone on the pull request’s own host', async () => {
    const head = await pushPullHead(widgets(), 1);
    const enterprise = await repoWithRemote(world.base, 'widgets-ghe');
    git(enterprise.root, 'remote', 'set-url', 'origin', 'https://ghe.example.com/acme/widgets.git');
    await send(world, 'post', '/api/projects', { rootPath: enterprise.root }).expect(201);
    await world.t.db.query(
      `UPDATE projects SET created_at = now() - interval '1 day' WHERE root_path = $1`,
      [widgets()],
    );
    addPull(world, 1, { sha: head });
    const refused = await send(world, 'post', '/api/github/reviews', { pull: 'acme/widgets#1' });
    expect(refused.status).toBe(400);
    await send(world, 'get', '/api/github/inbox').expect(200);
    const { placed, note, workflowRunId } = await place();
    expect(placed).toMatchObject({ kind: 'checkout', replaces: widgets() });
    expect(note).toBeNull();
    const { rows } = await world.t.db.query<{ pull_host: string }>(
      'SELECT pull_host FROM github_reviews WHERE workflow_run_id = $1',
      [workflowRunId],
    );
    expect(rows[0]!.pull_host).toBe('github.com');
    await removeRunCheckout(world.t.db, workflowRunId);
  });

  it('says when the pull request could not be fetched into the linked folder', async () => {
    addPull(world, 1, { sha: 'b'.repeat(40) });
    const { placed, note } = await place();
    expect(placed.kind).toBe('none');
    expect(note).toMatch(/^Spark couldn’t fetch this pull request into .*widgets/);
    expect(note).toContain('read the description and diff instead');
  });

  it('picks the clone whose GitHub id is the pull request’s repository', async () => {
    const head = await pushPullHead(widgets(), 1);
    const other = await repoWithRemote(world.base, 'widgets-other');
    git(other.root, 'remote', 'set-url', 'origin', REMOTE_URL);
    await send(world, 'post', '/api/projects', { rootPath: other.root }).expect(201);
    await world.t.db.query(
      `UPDATE projects SET created_at = now() - interval '1 day' WHERE root_path = $1`,
      [widgets()],
    );
    addPull(world, 1, { sha: head, repoId: 77 });
    const started = await startedReview(world, 1);
    await repoLookupsSettled();
    await world.t.db.query(
      `UPDATE projects SET repo_id = CASE WHEN root_path = $1 THEN 77 ELSE 88 END`,
      [widgets()],
    );
    const placed = await placeReview({
      db: world.t.db,
      workspaceId: world.t.workspaceId,
      workflowRunId: started.workflowRunId,
      pullId: 'acme/widgets#1',
      head: (await getReview(world.t.db, world.t.workspaceId, started.id))!.headSha,
    });
    expect(placed).toMatchObject({ kind: 'checkout', replaces: widgets() });
    const { rows } = await world.t.db.query<{ pull_repo_id: string }>(
      'SELECT pull_repo_id FROM github_reviews WHERE id = $1',
      [started.id],
    );
    expect(rows[0]!.pull_repo_id).toBe('77');
    await removeRunCheckout(world.t.db, started.workflowRunId);
  });

  it('says the repository is not linked', async () => {
    addPull(world, 1);
    const started = await startedReview(world, 1);
    await world.t.db.query('DELETE FROM projects');
    const placed = await placeReview({
      db: world.t.db,
      workspaceId: world.t.workspaceId,
      workflowRunId: started.workflowRunId,
      pullId: 'acme/widgets#1',
      head: 'a'.repeat(40),
    });
    expect(placed.kind).toBe('none');
    const review = await getReview(world.t.db, world.t.workspaceId, started.id);
    expect(review!.folderNote).toBe(NOT_LINKED_NOTE);
  });
});
