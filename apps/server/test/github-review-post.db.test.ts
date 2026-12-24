import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { POST_REFUSALS } from '../src/github-inbox/review/decide.ts';
import { saveReviewSettings } from '../src/github-inbox/review/settings.ts';
import { getReview } from '../src/github-inbox/review/views.ts';
import { callSparkTool } from '../src/spark-mcp/server.ts';
import { githubReviewPostTool } from '../src/spark-mcp/tools/github-review-post-tool.ts';
import { newSpark, useWorkflowsDir } from './crew-workflow-support.ts';
import {
  SHA,
  addPull,
  addStepResultColumns,
  reviewPostContext,
  reviewWorld,
  startedReview,
  type ReviewWorld,
  type StartedReview,
  REVIEW_ON,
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

async function switchedOnReview(): Promise<StartedReview> {
  await saveReviewSettings(world.t.db, world.t.workspaceId, world.deps.store, {
    reviewer: { kind: 'spark', id: sparkId },
    ...REVIEW_ON,
  });
  addPull(world, 1);
  return startedReview(world);
}

function caller(run: StartedReview) {
  const { context, recorded } = reviewPostContext(world, run.runId);
  return {
    recorded,
    call: (args: object) => callSparkTool(githubReviewPostTool, args, context),
  };
}

const textOf = (result: CallToolResult) =>
  result.content.map((block) => (block.type === 'text' ? block.text : '')).join('');

const pull = () => world.github.github.pulls[0]!;

const audits = (recorded: { audited: unknown[] }) =>
  recorded.audited.map((entry) => (entry as { params: Record<string, unknown> }).params);

describe('inline comments', () => {
  it('sends them with the review, redacted, and audits only their count', async () => {
    const run = await switchedOnReview();
    const { call, recorded } = caller(run);
    const token = 'ghp_' + 'x'.repeat(36);

    const posted = await call({
      action: 'comment',
      body: 'Overall fine.',
      comments: [
        { path: 'src/app.ts', line: 1, body: 'Rename this.' },
        { path: 'src/app.ts', line: 1, side: 'LEFT', body: `Old token ${token}` },
      ],
    });

    expect(posted.isError).toBeUndefined();
    const [review] = pull().reviews!;
    expect(pull().reviewComments).toEqual([
      expect.objectContaining({
        path: 'src/app.ts',
        line: 1,
        body: 'Rename this.',
        pull_request_review_id: review!.id,
      }),
      expect.objectContaining({ side: 'LEFT', pull_request_review_id: review!.id }),
    ]);
    expect(pull().reviewComments![1]!.body).not.toContain(token);
    expect(audits(recorded)).toEqual([
      expect.objectContaining({
        event: 'COMMENT',
        pull: 'acme/widgets#1',
        mayApprove: true,
        comments: 2,
        outcome: 'posted',
      }),
    ]);
    expect(JSON.stringify(recorded.audited)).not.toContain('Rename this');
    expect(JSON.stringify(recorded.audited)).not.toContain('src/app.ts');
  });

  it('refuses an inline comment without a line, posting nothing', async () => {
    const run = await switchedOnReview();
    const { call } = caller(run);
    const refused = await call({
      action: 'comment',
      body: 'x',
      comments: [{ path: 'src/app.ts', body: 'Where?' }],
    });
    expect(textOf(refused)).toContain(POST_REFUSALS.newComment);
    expect(pull().reviews ?? []).toEqual([]);
  });
});

describe('updating an earlier review', () => {
  it('edits the latest review Spark posted, by default, and records it', async () => {
    const run = await switchedOnReview();
    const { call, recorded } = caller(run);
    await call({ action: 'comment', body: 'First take.' });
    await call({
      action: 'comment',
      body: 'Second take.',
      comments: [{ path: 'src/app.ts', line: 1, body: 'Nit.' }],
    });
    const [first, second] = pull().reviews!;
    const inline = pull().reviewComments![0]!;

    const updated = await call({
      action: 'update',
      body: 'Second take, revised.',
      comments: [{ id: inline.id, body: 'Nit, revised.' }],
    });

    expect(updated.isError).toBeUndefined();
    expect(first!.body).toBe('First take.');
    expect(second!.body).toBe('Second take, revised.');
    expect(inline.body).toBe('Nit, revised.');
    expect(pull().reviews).toHaveLength(2);
    const review = await getReview(world.t.db, world.t.workspaceId, run.id);
    expect(review!.posted.map((post) => post.kind)).toEqual(['comment', 'comment', 'comment']);
    expect(review!.posted[2]!.url).toBe(second!.html_url);
    expect(audits(recorded).at(-1)).toMatchObject({
      event: 'UPDATE',
      outcome: 'posted',
      comments: 1,
    });
    expect(JSON.stringify(recorded.audited)).not.toContain('revised');
  });

  it('edits an earlier review by id, from a later review run of the same pull request', async () => {
    const run = await switchedOnReview();
    await caller(run).call({ action: 'comment', body: 'Old.' });
    await caller(run).call({ action: 'comment', body: 'Newer.' });
    const [old] = pull().reviews!;
    await world.t.db.query(`UPDATE github_reviews SET state = 'done' WHERE id = $1`, [run.id]);
    const later = await startedReview(world);

    const updated = await caller(later).call({
      action: 'update',
      reviewId: old!.id,
      body: 'Old, now outdated.',
    });

    expect(updated.isError).toBeUndefined();
    expect(pull().reviews!.map((review) => review.body)).toEqual(['Old, now outdated.', 'Newer.']);
  });

  it('refuses a review Spark did not post, and one with nothing posted yet', async () => {
    const run = await switchedOnReview();
    pull().reviews = [
      { id: 555, user: { login: 'bob' }, state: 'COMMENTED', body: 'Mine.', html_url: 'x' },
    ];
    const { call, recorded } = caller(run);

    expect(textOf(await call({ action: 'update', body: 'Hijack.' }))).toContain(
      POST_REFUSALS.noEarlierReview,
    );
    expect(textOf(await call({ action: 'update', reviewId: 555, body: 'Hijack.' }))).toContain(
      POST_REFUSALS.notOurs,
    );
    expect(pull().reviews![0]!.body).toBe('Mine.');
    expect(audits(recorded).at(-1)).toMatchObject({
      event: 'UPDATE',
      outcome: 'refused',
      reason: POST_REFUSALS.notOurs,
      pull: 'acme/widgets#1',
    });
  });

  it('records a partial update when an inline comment edit fails after the body changed', async () => {
    const run = await switchedOnReview();
    const { call, recorded } = caller(run);
    await call({
      action: 'comment',
      body: 'Take.',
      comments: [
        { path: 'src/app.ts', line: 1, body: 'One.' },
        { path: 'src/app.ts', line: 2, body: 'Two.' },
      ],
    });
    const [first, second] = pull().reviewComments!;
    second!.locked = true;
    const review = pull().reviews![0]!;

    const failed = await call({
      action: 'update',
      body: 'Take, revised.',
      comments: [
        { id: first!.id, body: 'One, revised.' },
        { id: second!.id, body: 'Two, revised.' },
      ],
    });

    expect(failed.isError).toBe(true);
    expect(textOf(failed)).toContain(`review ${review.id}`);
    expect(textOf(failed)).toContain('1 of 2 inline comments');
    expect(review.body).toBe('Take, revised.');
    expect(first!.body).toBe('One, revised.');
    const stored = await getReview(world.t.db, world.t.workspaceId, run.id);
    expect(stored!.posted).toHaveLength(2);
    expect(audits(recorded).at(-1)).toMatchObject({
      event: 'UPDATE',
      outcome: 'failed',
      reviewId: review.id,
      edited: 1,
    });
    expect(JSON.stringify(recorded.audited)).not.toContain('revised');
  });

  it('refuses to edit an inline comment outside that review', async () => {
    const run = await switchedOnReview();
    const { call } = caller(run);
    await call({ action: 'comment', body: 'Mine.' });
    pull().reviewComments = [
      { id: 41, path: 'a.ts', line: 1, user: { login: 'bob' }, body: 'Bob’s.' },
    ];
    const refused = await call({
      action: 'update',
      body: 'Mine, revised.',
      comments: [{ id: 41, body: 'Overwritten.' }],
    });
    expect(textOf(refused)).toContain(POST_REFUSALS.notInReview);
    expect(pull().reviewComments![0]!.body).toBe('Bob’s.');
    expect(pull().reviews![0]!.body).toBe('Mine.');
  });
});

async function earlierStep(
  run: StartedReview,
  stepId: string,
  outcome: string | null,
  refused: object[] = [],
  state = 'succeeded',
) {
  await world.t.db.query(
    `INSERT INTO workflow_run_steps
       (workflow_run_id, step_id, position, spark_id, state, outcome, refused, finished_at)
     VALUES ($1, $2, -1, $3, $6, $4, $5::jsonb, now())`,
    [run.workflowRunId, stepId, sparkId, outcome, JSON.stringify(refused), state],
  );
}

describe('approving after earlier steps', () => {
  it('refuses while an earlier step is partial, naming it, and audits the refusal', async () => {
    const run = await switchedOnReview();
    await earlierStep(run, 'tests', 'partial');
    const { call, recorded } = caller(run);

    const refused = await call({ action: 'approve', body: 'Ship it.' });

    expect(textOf(refused)).toContain('Not approved: tests is partial');
    expect(textOf(refused)).toContain('Post a comment instead.');
    expect(pull().reviews ?? []).toEqual([]);
    expect(audits(recorded)).toEqual([
      expect.objectContaining({
        event: 'APPROVE',
        mayApprove: true,
        pull: 'acme/widgets#1',
        outcome: 'refused',
      }),
    ]);
    expect((await call({ action: 'comment', body: 'Tests unfinished.' })).isError).toBeUndefined();
  });

  it('approves after an earlier step that recovered from a refused command', async () => {
    const run = await switchedOnReview();
    await earlierStep(run, 'lint', 'done', [{ what: 'npm install', reason: 'no network' }]);
    const approved = await caller(run).call({ action: 'approve', body: 'Ship it.' });
    expect(approved.isError).toBeUndefined();
    expect(pull().reviews).toHaveLength(1);
  });

  it('refuses after an earlier step failed with no outcome, and still lets it comment', async () => {
    const run = await switchedOnReview();
    await earlierStep(run, 'build', null, [], 'failed');
    const { call } = caller(run);
    const refused = await call({ action: 'approve', body: 'Ship it.' });
    expect(textOf(refused)).toContain('Not approved: build failed');
    expect(pull().reviews ?? []).toEqual([]);
    expect((await call({ action: 'comment', body: 'Build failed.' })).isError).toBeUndefined();
  });

  it('approves when every earlier step is done', async () => {
    const run = await switchedOnReview();
    await earlierStep(run, 'tests', 'done');
    const approved = await caller(run).call({
      action: 'approve',
      body: 'Ship it.',
      comments: [{ path: 'src/app.ts', line: 1, body: 'Nice.' }],
    });
    expect(approved.isError).toBeUndefined();
    expect(pull().reviews).toEqual([
      expect.objectContaining({ state: 'APPROVED', commit_id: SHA }),
    ]);
    expect(pull().reviewComments).toHaveLength(1);
  });
});

it('wakes the pull watch when a review is posted without opening the inbox', async () => {
  const run = await switchedOnReview();
  const { db, workspaceId } = world.t;
  await db.query(
    `INSERT INTO pr_watches (id,workspace_id,conversation_id,host,owner,repo,number,url,branch,follow_up,phase,next_poll_at)
 VALUES(gen_random_uuid(),$1,$2,'github.com','acme','widgets',1,'https://github.com/acme/widgets/pull/1','fix',true,'watching',now()+interval '5 minutes')`,
    [workspaceId, run.conversationId],
  );
  const result = await caller(run).call({ action: 'comment', body: 'Check the login path.' });
  expect(result.isError).toBeUndefined();
  const { rows } = await db.query(
    'SELECT next_poll_at<=now() AS due FROM pr_watches WHERE conversation_id=$1',
    [run.conversationId],
  );
  expect(rows).toEqual([{ due: true }]);
});
