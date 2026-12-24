import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  githubLinkedPullListSchema,
  githubReviewListSchema,
  githubReviewLiveSchema,
  githubReviewSchema,
} from '@spark-outpost/contracts';
import { finishWorkflowRun, settleStep } from '../src/crew-flows/run-records.ts';
import { POST_REFUSALS } from '../src/github-inbox/review/decide.ts';
import { enqueueReview } from '../src/github-inbox/review/queue.ts';
import { startDueReviews } from '../src/github-inbox/review/runner.ts';
import { saveReviewSettings } from '../src/github-inbox/review/settings.ts';
import { reviewOptions, settleReviewOfWorkflowRun } from '../src/github-inbox/review/settle.ts';
import { sparkAvailability } from '../src/spark-mcp/availability.ts';
import { callSparkTool, sparkToolsFor } from '../src/spark-mcp/server.ts';
import { githubReviewPostTool } from '../src/spark-mcp/tools/github-review-post-tool.ts';
import { newSpark, useWorkflowsDir } from './crew-workflow-support.ts';
import {
  NEW_SHA,
  REVIEW_OFF,
  REVIEW_ON,
  SHA,
  addPull,
  addStepResultColumns,
  reviewPostContext,
  reviewWorld,
  send,
  startedReview,
  type ReviewWorld,
  type StartedReview,
} from './github-review-support.ts';

let world: ReviewWorld;
let dropWorkflows: () => Promise<void>;
let sparkId: string;

beforeEach(async () => {
  dropWorkflows = await useWorkflowsDir();
  world = await reviewWorld();
  await addStepResultColumns(world);
  sparkId = (await newSpark(world.t, 'Pip')).id;
});

afterEach(async () => {
  await world.close();
  await dropWorkflows();
});

async function settings(choice: { autoReview: boolean; repos: { repo: string; on: boolean }[] }) {
  await saveReviewSettings(world.t.db, world.t.workspaceId, world.deps.store, {
    reviewer: { kind: 'spark', id: sparkId },
    ...choice,
  });
}

async function offered(runId: string): Promise<boolean> {
  const { context } = reviewPostContext(world, runId);
  const available = await sparkAvailability(context.deps, context.scope);
  return sparkToolsFor(context.scope, available).some(
    (tool) => tool.name === githubReviewPostTool.name,
  );
}

async function finish(run: StartedReview, note: string) {
  await settleStep(world.t.db, run.workflowRunId, 'try-it', 'succeeded', note);
  await finishWorkflowRun(world.t.db, run.workflowRunId, 'succeeded', null);
  await settleReviewOfWorkflowRun(world.t.db, run.workflowRunId);
}

async function startLinked(link: string): Promise<StartedReview> {
  const queued = await send(world, 'post', '/api/github/reviews', { link }).expect(201);
  world.clock.now = Math.max(world.clock.now, Date.now()) + 1000;
  await startDueReviews(world.deps);
  const { rows } = await world.t.db.query<{
    workflow_run_id: string;
    run_id: string;
    conversation_id: string;
    material: string;
  }>(
    `SELECT g.workflow_run_id, w.run_id, g.conversation_id, g.material
     FROM github_reviews g JOIN workflow_runs w ON w.id = g.workflow_run_id WHERE g.id = $1`,
    [queued.body.id],
  );
  const row = rows[0]!;
  return {
    id: queued.body.id,
    workflowRunId: row.workflow_run_id,
    runId: row.run_id,
    conversationId: row.conversation_id,
    material: row.material,
  };
}

describe('the posting tool', () => {
  it('is offered in a review of a switched-on repository, with the switch for automatic starts off too', async () => {
    await settings({ autoReview: false, repos: REVIEW_ON.repos });
    addPull(world, 1);
    const run = await startedReview(world);

    expect(await offered(run.runId)).toBe(true);
    const options = await reviewOptions(world.t.db, world.t.workspaceId, run.workflowRunId);
    expect(options?.permission).toEqual({ mayPost: true });
  });

  it('is not offered when Review now runs on a repository that is not switched on', async () => {
    await settings(REVIEW_OFF);
    addPull(world, 1);
    const run = await startedReview(world);

    expect(await offered(run.runId)).toBe(false);
    const options = await reviewOptions(world.t.db, world.t.workspaceId, run.workflowRunId);
    expect(options?.permission).toEqual({ mayPost: false });
    const { context } = reviewPostContext(world, run.runId);
    const refused = await callSparkTool(
      githubReviewPostTool,
      { action: 'comment', body: 'Reviewed.' },
      context,
    );
    expect(JSON.stringify(refused.content)).toContain(POST_REFUSALS.noPost);
    expect(world.github.github.pulls[0]!.reviews ?? []).toEqual([]);
  });

  it('is not offered in a review started from a pasted link to another repository', async () => {
    await settings(REVIEW_ON);
    addPull(world, 7, {
      owner: 'tessellate',
      repo: 'atlas-ui',
      title: 'Keyboard focus ring on map pins',
      openedBy: 'noor',
      requestedReviewers: [],
      html_url: 'https://github.com/tessellate/atlas-ui/pull/7',
    });
    const run = await startLinked('https://github.com/tessellate/atlas-ui/pull/7/files');

    expect(await offered(run.runId)).toBe(false);
  });
});

describe('a review from a pasted link', () => {
  beforeEach(async () => {
    await settings(REVIEW_OFF);
    addPull(world, 7, {
      owner: 'tessellate',
      repo: 'atlas-ui',
      title: 'Keyboard focus ring on map pins',
      openedBy: 'noor',
      requestedReviewers: [],
      html_url: 'https://github.com/tessellate/atlas-ui/pull/7',
    });
  });

  it('is refused for text that is no pull request link', async () => {
    await send(world, 'post', '/api/github/reviews', { link: 'token' }).expect(400);
    await send(world, 'post', '/api/github/reviews', {
      link: 'https://github.com/tessellate/atlas-ui/issues/7',
    }).expect(400);
    await send(world, 'post', '/api/github/reviews', {}).expect(400);
  });

  it('starts with the picked reviewer and is listed with its title, author and result', async () => {
    const run = await startLinked('github.com/tessellate/atlas-ui/pull/7');
    const review = await send(world, 'get', '/api/github/reviews?pull=tessellate/atlas-ui%237');
    expect(githubReviewListSchema.parse(review.body).reviews[0]).toMatchObject({
      id: run.id,
      pull: 'tessellate/atlas-ui#7',
      fromLink: true,
      state: 'running',
      reviewer: { name: 'Pip' },
      workflowRunId: run.workflowRunId,
    });
    expect(run.material).toContain('Title: Keyboard focus ring on map pins');

    await finish(run, '[Medium] src/map/pin.ts:14 The ring is clipped.\nResult: done');
    const listed = await send(world, 'get', '/api/github/reviews/linked').expect(200);
    expect(githubLinkedPullListSchema.parse(listed.body).pulls).toEqual([
      {
        id: 'tessellate/atlas-ui#7',
        url: 'https://github.com/tessellate/atlas-ui/pull/7',
        repo: 'tessellate/atlas-ui',
        number: 7,
        title: 'Keyboard focus ring on map pins',
        author: 'noor',
        headSha: SHA,
        requestedAt: expect.any(String),
        projectId: null,
        review: expect.objectContaining({
          state: 'done',
          counts: { critical: 0, high: 0, medium: 1, low: 0 },
        }),
      },
    ]);
  });

  it('keeps a completed manual review accessible during and after a failed retry', async () => {
    const run = await startLinked('github.com/tessellate/atlas-ui/pull/7');
    await finish(run, 'No findings.\nResult: done');
    await world.t.db.query("UPDATE github_reviews SET source='manual' WHERE id=$1", [run.id]);
    const retry = await send(world, 'post', '/api/github/reviews', {
      pull: 'tessellate/atlas-ui#7',
    }).expect(201);
    for (const state of ['queued', 'failed']) {
      if (state === 'failed')
        await world.t.db.query(
          "UPDATE github_reviews SET state='failed', finished_at=now() WHERE id=$1",
          [retry.body.id],
        );
      const listed = await send(world, 'get', '/api/github/reviews/linked').expect(200);
      expect(listed.body.pulls).toMatchObject([{ id: 'tessellate/atlas-ui#7', review: { state } }]);
    }
  });

  it('names the linked project of a pasted link’s repository, and none when no project has it', async () => {
    addPull(world, 1);
    await startLinked('https://github.com/acme/widgets/pull/1');
    await startLinked('https://github.com/tessellate/atlas-ui/pull/7');
    const listed = await send(world, 'get', '/api/github/reviews/linked').expect(200);
    const projects = githubLinkedPullListSchema
      .parse(listed.body)
      .pulls.map((pull) => [pull.id, pull.projectId]);
    expect(projects.toSorted()).toEqual([
      ['acme/widgets#1', world.projectId],
      ['tessellate/atlas-ui#7', null],
    ]);
  });

  it('can be reviewed again later without the link, since Spark kept where it lives', async () => {
    const run = await startLinked('https://github.com/tessellate/atlas-ui/pull/7');
    await finish(run, 'No findings.\nResult: done');
    const again = await send(world, 'post', '/api/github/reviews', {
      pull: 'tessellate/atlas-ui#7',
    }).expect(201);
    const second = githubReviewSchema.parse(again.body);
    expect(second.id).not.toBe(run.id);
    world.clock.now = Math.max(world.clock.now, Date.now()) + 1000;
    await startDueReviews(world.deps);
    const { rows } = await world.t.db.query<{ workflow_run_id: string }>(
      'SELECT workflow_run_id FROM github_reviews WHERE id=$1',
      [second.id],
    );
    await finish({ ...run, workflowRunId: rows[0]!.workflow_run_id }, 'No findings.\nResult: done');
    await send(world, 'post', '/api/github/reviews', { pull: second.pull }).expect(201);
    const listed = await send(world, 'get', '/api/github/reviews/linked').expect(200);
    expect(githubLinkedPullListSchema.parse(listed.body).pulls).toMatchObject([
      { id: second.pull, review: { state: 'queued' } },
    ]);
  });
});

describe('a review whose pull request has a recorded host', () => {
  const OTHER_HOST = 'github.example.test';
  const NO_CONNECTION = 'No GitHub connection reaches this repository.';

  async function queueOn(host: string) {
    return enqueueReview(world.t.db, {
      workspaceId: world.t.workspaceId,
      pull: 'acme/widgets#1',
      headSha: SHA,
      reviewer: { kind: 'spark', id: sparkId, name: 'Pip' },
      source: 'link',
      dueAt: new Date(world.clock.now),
      link: {
        host,
        title: 'Change 1',
        author: 'alice',
        url: `https://${host}/acme/widgets/pull/1`,
      },
    });
  }

  const stored = async (id: string) =>
    (
      await world.t.db.query<{ state: string; error: string | null; material: string | null }>(
        'SELECT state, error, material FROM github_reviews WHERE id = $1',
        [id],
      )
    ).rows[0]!;

  it('is never read from a repository of the same name on another host', async () => {
    await settings(REVIEW_OFF);
    addPull(world, 1);
    const id = await queueOn(OTHER_HOST);
    world.clock.now += 1000;
    await startDueReviews(world.deps);

    expect(await stored(id)).toEqual({ state: 'failed', error: NO_CONNECTION, material: null });
  });

  it('is never posted to a repository of the same name on another host', async () => {
    await settings(REVIEW_ON);
    addPull(world, 1);
    const run = await startedReview(world);
    await world.t.db.query('UPDATE github_reviews SET pull_host = $2 WHERE id = $1', [
      run.id,
      OTHER_HOST,
    ]);
    const { context } = reviewPostContext(world, run.runId);
    const refused = await callSparkTool(
      githubReviewPostTool,
      { action: 'comment', body: 'Reviewed.' },
      context,
    ).then(
      (result) => JSON.stringify(result.content),
      (error: Error) => error.message,
    );

    expect(refused).toContain(NO_CONNECTION);
    expect(world.github.github.pulls[0]!.reviews ?? []).toEqual([]);
  });

  it('is read on its own host when that is where the pull request is', async () => {
    await settings(REVIEW_OFF);
    addPull(world, 1);
    const id = await queueOn('github.com');
    world.clock.now += 1000;
    await startDueReviews(world.deps);

    expect(await stored(id)).toMatchObject({ state: 'running', error: null });
  });
});

describe('the reviews of one pull request', () => {
  it('lists every reviewed commit, newest first, each with its own result', async () => {
    await settings(REVIEW_OFF);
    addPull(world, 1);
    const first = await startedReview(world);
    await finish(first, '[High] src/app.ts:1 Broken.\nResult: done');
    world.github.github.pulls[0]!.sha = NEW_SHA;
    const second = await startedReview(world);
    await finish(second, 'No findings.\nResult: done');

    const listed = await send(world, 'get', '/api/github/reviews?pull=acme/widgets%231');
    const reviews = githubReviewListSchema.parse(listed.body).reviews;
    expect(reviews.map((review) => [review.id, review.headSha, review.state])).toEqual([
      [second.id, NEW_SHA, 'done'],
      [first.id, SHA, 'done'],
    ]);
    expect(reviews[1]!.body).toContain('[High] src/app.ts:1 Broken.');
    expect(reviews[0]!.steps[0]).toMatchObject({
      state: 'succeeded',
      finishedAt: expect.any(String),
    });

    const inbox = await send(world, 'get', '/api/github/inbox?refresh=1').expect(200);
    const item = (inbox.body.items as { number: number; review: unknown }[]).find(
      (entry) => entry.number === 1,
    );
    expect(item?.review).toMatchObject({
      state: 'done',
      stale: false,
      counts: { critical: 0, high: 0, medium: 0, low: 0 },
    });
  });
});

describe('a running review, live', () => {
  it('shows each step’s tool steps and the findings written so far', async () => {
    await settings(REVIEW_OFF);
    addPull(world, 1);
    const run = await startedReview(world);
    await world.t.db.query(
      `UPDATE workflow_run_steps SET run_id = $2, state = 'running', started_at = now()
       WHERE workflow_run_id = $1`,
      [run.workflowRunId, run.runId],
    );
    const event = (seq: number, type: string, payload: object) =>
      world.t.db.query(
        'INSERT INTO run_events (run_id, seq, type, payload) VALUES ($1, $2, $3, $4)',
        [run.runId, 1000 + seq, type, JSON.stringify(payload)],
      );
    await event(1, 'STEP_STARTED', { stepName: 'Read `src/app.ts`', timestamp: 5000 });
    await event(2, 'STEP_FINISHED', { stepName: 'Read `src/app.ts`', timestamp: 6000 });
    await event(3, 'TEXT_MESSAGE_CONTENT', { messageId: 'm1', delta: '[High] src/app.ts:1 Bro' });
    await event(4, 'TEXT_MESSAGE_CONTENT', { messageId: 'm1', delta: 'ken.\n' });
    await event(5, 'STEP_STARTED', { stepName: 'Searching for `token`', timestamp: 7000 });

    const live = await send(world, 'get', `/api/github/reviews/${run.id}/live`).expect(200);
    expect(githubReviewLiveSchema.parse(live.body)).toEqual({
      steps: [
        {
          stepId: 'try-it',
          activity: [
            { name: 'Read `src/app.ts`', done: true, kind: null, at: 5000 },
            { name: 'Searching for `token`', done: false, kind: null, at: 7000 },
          ],
        },
      ],
      text: '[High] src/app.ts:1 Broken.\n',
    });
    await send(world, 'get', '/api/github/reviews/nope/live').expect(400);
  });
});
