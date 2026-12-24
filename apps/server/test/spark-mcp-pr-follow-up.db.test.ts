import { pullRefresher } from '../src/pr-tracking/refresh.ts';
import { GitHubApiError } from '../src/ship/github/connection.ts';
import { createTestApp, localClient } from './app-support.ts';
import { checkPullSchedules, editCheck, readScheduledPull } from '../src/pr-tracking/check-ins.ts';
import { chatPullList } from '../src/pr-follow-up/view.ts';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SPARK_ACTION_OPTION, type PrWatch } from '@spark-outpost/contracts';
import { feedbackFor, insertFeedback, saveWatch } from '../src/persistence/pr-watches.ts';
import { pollDue, pollWatch } from '../src/pr-follow-up/poller.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { fakeFeedbackGitHub } from './fake-github-feedback.ts';
import {
  current,
  followUpDeps,
  heldAndDisputed,
  openPull,
  startFakeWorker,
  type OpenPull,
  type RoundCall,
} from './pr-follow-up-support.ts';
import {
  answerCard,
  confirmCard,
  recordedHooks,
  startSparkTools,
  type RecordedHooks,
  type SparkToolsHarness,
} from './spark-mcp-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let base: string;
let worker: Worker;
let pull: OpenPull;
let recorded: RecordedHooks;
let tools: SparkToolsHarness;

beforeAll(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'spark-mcp-follow-up-')));
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

beforeEach(async (context) => {
  t = await createTestDb();
  worker = startFakeWorker(t);
  pull = await openPull(t, base, context.task.id);
  await insertFeedback(t.db, pull.watch.id, heldAndDisputed);
  const { rows } = await t.db.query<{ id: string }>(
    'SELECT id FROM runs WHERE conversation_id = $1 LIMIT 1',
    [pull.conversationId],
  );
  recorded = recordedHooks();
  tools = await startSparkTools(t, {
    conversationId: pull.conversationId,
    runId: rows[0]!.id,
    actions: recorded.hooks,
  });
});

afterEach(async () => {
  recorded.stop();
  await tools.close();
  await worker.stop();
  await t.cleanup();
});

function target() {
  return {
    db: t.db,
    workspaceId: t.workspaceId,
    chat: pull.conversationId,
    id: pull.watch.id,
    sha: pull.sha,
  };
}

describe('Spark tools for PR follow-up', { timeout: 60_000 }, () => {
  it('schedules only with confirmation and delivers once after wake without requesting a fix', async () => {
    const { db, workspaceId, chat, id, sha } = target();
    await db.query('UPDATE pr_watches SET head_sha=$2 WHERE id=$1', [id, sha]);
    const read = async () => (await chatPullList(db, workspaceId, chat)).watches[0]!;
    await tools.call('spark_pr_follow_up_round', {
      action: 'schedule',
      schedule: { minutes: 30, lookout: true },
    });
    expect((await read()).checkIn).toBeNull();
    const card = await confirmCard(t);
    expect(card.payload.sparkAction).toMatchObject({ action: 'pr_check', plan: { head: sha } });
    expect(card.payload.sparkResult).toMatchObject({ state: 'done' });
    const state = (await read()).checkIn!;
    const due = new Date(Date.parse(state.next!) + 180000);
    expect(
      await editCheck(db, workspaceId, chat, id, { version: null, change: { kind: 'remove' } }),
    ).toBe(false);
    await checkPullSchedules(db, workspaceId, due);
    expect((await read()).checkResults).toHaveLength(0);
    const fake = fakeFeedbackGitHub({ sha });
    fake.pull.checkRuns = [{ id: 11, name: 'test', status: 'completed', conclusion: 'success' }];
    const rounds: RoundCall[] = [];
    const deps = { ...followUpDeps(t, fake, rounds), now: () => due };
    const before = await current(t, pull.watch);
    await Promise.all([readScheduledPull(deps, before), readScheduledPull(deps, before)]);
    expect(rounds).toEqual([]);
    const client = localClient(createTestApp(t));
    const oldFeed = await client.get('/api/attention').expect(200);
    const newFeed = await client.get('/api/attention?prChecks=1').expect(200);
    const result = expect.objectContaining({ kind: 'pr-check' });
    expect(oldFeed.body).not.toMatchObject({ items: expect.arrayContaining([result]) });
    expect(newFeed.body).toMatchObject({ items: expect.arrayContaining([result]) });
    await Promise.all([
      checkPullSchedules(db, workspaceId, due),
      checkPullSchedules(db, workspaceId, due),
    ]);
    expect((await read()).checkResults).toEqual([
      expect.objectContaining({ late: true, message: expect.stringContaining('Checks passing') }),
    ]);
    expect((await current(t, pull.watch)).requested).toBe(false);
  });
  it.each(['passing', 'approved', 'both'] as const)(
    'reports once when %s is satisfied',
    async (until) => {
      const { db, workspaceId, chat, id, sha } = target();
      await db.query('UPDATE pr_watches SET head_sha=$2 WHERE id=$1', [id, sha]);
      const read = async () => (await chatPullList(db, workspaceId, chat)).watches[0]!;
      await tools.call('spark_pr_follow_up_round', {
        action: 'schedule',
        schedule: { until, lookout: true },
      });
      expect((await read()).checkIn).toBeNull();
      await confirmCard(t);
      expect((await read()).checkIn?.timing).toEqual({ kind: 'until', condition: until });
      const fake = fakeFeedbackGitHub({ sha });
      const run = async () => {
        const now = new Date((await read()).checkIn?.next ?? Date.now());
        await checkPullSchedules(db, workspaceId, now);
        await readScheduledPull(
          { ...followUpDeps(t, fake, []), now: () => now },
          await current(t, pull.watch),
        );
        return read();
      };
      fake.pull.checkRuns = [{ id: 11, name: 'test', status: 'completed', conclusion: 'failure' }];
      fake.pull.reviews = [
        { id: 1, user: { login: 'reviewer' }, body: 'Good', state: 'COMMENTED' },
      ];
      expect((await run()).checkResults).toHaveLength(0);
      if (until !== 'approved') fake.pull.checkRuns[0]!.conclusion = 'success';
      if (until === 'both')
        expect(await run()).toMatchObject({ checks: 'passing', checkResults: [] });
      if (until !== 'passing') fake.pull.reviews[0]!.state = 'APPROVED';
      const finished = await run();
      expect(finished.checkIn).toMatchObject({ finished: true, next: null, requested: null });
      expect(finished.checkResults).toHaveLength(1);
      expect((await run()).checkResults).toEqual(finished.checkResults);
    },
  );
  it('retries unavailable checks and reports a PR with no CI once', async () => {
    const { db, workspaceId, chat, id, sha } = target();
    await db.query("UPDATE pr_watches SET head_sha=$2,next_poll_at='2099-01-01' WHERE id=$1", [
      id,
      sha,
    ]);
    await editCheck(db, workspaceId, chat, id, {
      version: null,
      change: { kind: 'save', plan: { head: sha, lookout: false, timing: { kind: 'checks' } } },
    });
    const fake = fakeFeedbackGitHub({ sha });
    const deps = followUpDeps(t, fake, []);
    const now = new Date();
    await checkPullSchedules(db, workspaceId, now);
    await pollDue({ ...deps, now: () => now });
    const initial = await current(t, pull.watch);
    expect(initial.checkIn?.finished).toBe(false);
    const retry = new Date(initial.checkIn!.next!);
    await checkPullSchedules(db, workspaceId, retry);
    await pollDue({
      ...deps,
      now: () => retry,
      connect: async () => {
        throw new GitHubApiError(503, 'unavailable');
      },
    });
    const watch = await current(t, pull.watch);
    expect(watch.lastError).toBeTruthy();
    expect(watch.checkIn?.finished).toBe(false);
    const later = new Date(watch.checkIn!.next!);
    await checkPullSchedules(db, workspaceId, later);
    await pollDue({ ...deps, now: () => later });
    const result = (await chatPullList(db, workspaceId, chat)).watches[0]!;
    expect(result.checkResults?.[0]?.message).toContain('No checks reported');
    expect(result.checkIn?.finished).toBe(true);
    expect(result.lastError).toBeNull();
  });
  it('holds a due check through host backoff and discards approvals across revisions', async () => {
    const { db, workspaceId, chat, id, sha } = target();
    await db.query("UPDATE pr_watches SET head_sha=$2,next_poll_at='2099-01-01' WHERE id=$1", [
      id,
      sha,
    ]);
    await editCheck(db, workspaceId, chat, id, {
      version: null,
      change: {
        kind: 'save',
        plan: { head: sha, lookout: false, timing: { kind: 'until', condition: 'both' } },
      },
    });
    const fake = fakeFeedbackGitHub({
      sha,
      checkRuns: [{ id: 1, name: 'lint', status: 'completed', conclusion: 'success' }],
      reviews: [{ id: 1, user: { login: 'reviewer' }, body: 'ok', state: 'APPROVED' }],
    });
    const deps = followUpDeps(t, fake, []);
    const now = new Date();
    await checkPullSchedules(db, workspaceId, now);
    await pollDue({
      ...deps,
      now: () => now,
      connect: async () => {
        throw new GitHubApiError(429, 'slow down');
      },
    });
    await readScheduledPull({ ...deps, now: () => now }, await current(t, pull.watch));
    await pollDue({ ...deps, now: () => now });
    expect(
      await pullRefresher(db, 1).refresh({ workspaceId, conversationId: chat, watchId: id }),
    ).toEqual({ found: true, problem: 'rate_limit' });
    await db.query('UPDATE pr_watches SET refresh_requested=true,next_poll_at=$2 WHERE id=$1', [
      id,
      now,
    ]);
    await pollDue({ ...deps, now: () => now });
    for (const phase of ['fixing', 'confirming']) {
      await db.query('UPDATE pr_watches SET phase=$2,next_poll_at=$3 WHERE id=$1', [
        id,
        phase,
        now,
      ]);
      expect(await pollDue({ ...deps, now: () => now })).toBe(0);
    }
    await db.query("UPDATE pr_watches SET phase='watching' WHERE id=$1", [id]);
    expect(fake.reads).toHaveLength(0);
    await db.query(
      "UPDATE pr_watches SET refresh_requested=false,next_poll_at='2099-01-01' WHERE id=$1",
      [id],
    );
    expect((await current(t, pull.watch)).checkIn?.finished).toBe(false);
    const request = fake.request;
    fake.request = async (method, path, body) => {
      const reply = await request(method, path, body);
      if (path.includes('/reviews')) fake.pull.sha = 'c'.repeat(40);
      return reply;
    };
    await pollDue({ ...deps, now: () => new Date(now.getTime() + 86400000) });
    const result = (await chatPullList(db, workspaceId, chat)).watches[0]!;
    expect(result.checkResults?.[0]?.message).toContain('Revision changed');
    expect(result.review).toBe('none');
  });
  it('reports permanent loss of access and ends a conditional check', async () => {
    const { db, workspaceId, chat, id, sha } = target();
    await db.query('UPDATE pr_watches SET head_sha=$2 WHERE id=$1', [id, sha]);
    await editCheck(db, workspaceId, chat, id, {
      version: null,
      change: {
        kind: 'save',
        plan: { head: sha, lookout: false, timing: { kind: 'until', condition: 'approved' } },
      },
    });
    await checkPullSchedules(db, workspaceId, new Date());
    await readScheduledPull(
      { ...followUpDeps(t, fakeFeedbackGitHub({ sha }), []), connect: async () => null },
      await current(t, pull.watch),
    );
    const result = (await chatPullList(db, workspaceId, chat)).watches[0]!;
    expect(result.checkIn?.finished).toBe(true);
    expect(result.checkResults?.[0]?.message).toContain('GitHub permissions');
  });
  it('rejects an old confirmation after an intervening save and removal', async () => {
    const { db, workspaceId, chat, id, sha } = target();
    await db.query('UPDATE pr_watches SET head_sha=$2 WHERE id=$1', [id, sha]);
    await tools.call('spark_pr_follow_up_round', { action: 'schedule', schedule: { minutes: 30 } });
    await editCheck(db, workspaceId, chat, id, {
      version: null,
      change: { kind: 'save', plan: { head: sha, lookout: false, timing: { kind: 'checks' } } },
    });
    const state = (await current(t, pull.watch)).checkIn!;
    await editCheck(db, workspaceId, chat, id, {
      version: state.version,
      change: { kind: 'remove' },
    });
    expect((await confirmCard(t)).payload.sparkResult?.state).toBe('failed');
    expect((await current(t, pull.watch)).checkIn).toBeNull();
  });
  it.each(['fixing', 'confirming'])(
    'delivers a check without disturbing a %s round',
    async (phase) => {
      const { db, workspaceId, chat, id, sha } = target();
      await db.query(
        "UPDATE pr_watches SET head_sha=$2,phase=$3,next_poll_at='2099-01-01' WHERE id=$1",
        [id, sha, phase],
      );
      await editCheck(db, workspaceId, chat, id, {
        version: null,
        change: { kind: 'save', plan: { head: sha, lookout: false, timing: { kind: 'checks' } } },
      });
      const now = new Date();
      await checkPullSchedules(db, workspaceId, now);
      await pollDue({
        ...followUpDeps(t, fakeFeedbackGitHub({ sha: 'b'.repeat(40) }), []),
        now: () => now,
      });
      expect(await current(t, pull.watch)).toMatchObject({
        phase,
        headSha: sha,
        checkIn: { finished: true },
      });
    },
  );
  it('waits for CI and stops on a new revision', async () => {
    const { db, workspaceId, chat, id, sha } = target();
    await db.query("UPDATE pr_watches SET head_sha=$2,checks='pending' WHERE id=$1", [id, sha]);
    const read = async () => (await chatPullList(db, workspaceId, chat)).watches[0]!;
    const now = new Date();
    expect(
      await editCheck(db, workspaceId, chat, id, {
        version: null,
        change: { kind: 'save', plan: { head: sha, lookout: false, timing: { kind: 'checks' } } },
      }),
    ).toBe(true);
    await checkPullSchedules(db, workspaceId, now);
    const fake = fakeFeedbackGitHub({ sha });
    fake.pull.checkRuns = [{ id: 11, name: 'test', status: 'in_progress', conclusion: null }];
    await readScheduledPull(
      { ...followUpDeps(t, fake, []), now: () => now },
      await current(t, pull.watch),
    );
    await checkPullSchedules(db, workspaceId, now);
    expect((await read()).checkResults).toHaveLength(0);
    const later = new Date((await read()).checkIn!.next!);
    await checkPullSchedules(db, workspaceId, later);
    await readScheduledPull(
      { ...followUpDeps(t, fakeFeedbackGitHub({ sha: 'b'.repeat(40) }), []), now: () => later },
      await current(t, pull.watch),
    );
    await checkPullSchedules(db, workspaceId, later);
    expect((await read()).checkResults?.[0]?.message).toContain('Revision changed');
  });
  it('catches up once on weekdays, suppresses repeats and surfaces lost access', async () => {
    const { db, workspaceId, chat, id, sha } = target();
    const start = new Date(2026, 2, 6, 10);
    await db.query("UPDATE pr_watches SET head_sha=$2,next_poll_at='2099-01-01' WHERE id=$1", [
      id,
      sha,
    ]);
    const read = async () => (await chatPullList(db, workspaceId, chat)).watches[0]!;
    expect(
      await editCheck(
        db,
        workspaceId,
        chat,
        id,
        {
          version: null,
          change: {
            kind: 'save',
            plan: { head: sha, lookout: true, timing: { kind: 'weekdays', time: '09:00' } },
          },
        },
        start,
      ),
    ).toBe(true);
    expect((await read()).checkIn?.next).toBe(new Date(2026, 2, 9, 9).toISOString());
    const fake = fakeFeedbackGitHub({ sha });
    fake.pull.checkRuns = [{ id: 11, name: 'lint', status: 'completed', conclusion: 'success' }];
    const rounds: RoundCall[] = [];
    for (const day of [11, 12, 13]) {
      const now = new Date(2026, 2, day, 10);
      await checkPullSchedules(db, workspaceId, now);
      const deps = { ...followUpDeps(t, fake, rounds), now: () => now };
      if (day === 13) deps.connect = async () => null;
      await pollDue(deps);
      await checkPullSchedules(db, workspaceId, now);
    }
    const currentWatch = await read();
    expect(currentWatch.checkResults).toMatchObject([
      { quiet: false, message: expect.stringContaining('Could not refresh') },
      { quiet: true },
      { quiet: false, late: true },
    ]);
    expect(currentWatch.checkIn?.next).toBe(new Date(2026, 2, 16, 9).toISOString());
    expect(rounds).toEqual([]);
    await editCheck(db, workspaceId, chat, id, {
      version: currentWatch.checkIn!.version,
      change: { kind: 'pause' },
    });
    await editCheck(
      db,
      workspaceId,
      chat,
      id,
      { version: (await read()).checkIn!.version, change: { kind: 'resume' } },
      new Date(2026, 2, 19, 15),
    );
    expect((await read()).checkIn?.next).toBe(new Date(2026, 2, 20, 9).toISOString());
  });
  it('does not deliver in-flight data after pausing or archiving the chat', async () => {
    const { db, workspaceId, chat, id, sha } = target();
    await db.query('UPDATE pr_watches SET head_sha=$2 WHERE id=$1', [id, sha]);
    const read = async () => (await chatPullList(db, workspaceId, chat)).watches[0]!;
    await editCheck(db, workspaceId, chat, id, {
      version: null,
      change: { kind: 'save', plan: { head: sha, lookout: true, timing: { kind: 'checks' } } },
    });
    await checkPullSchedules(db, workspaceId, new Date());
    const before = await current(t, pull.watch);
    const deps = followUpDeps(t, fakeFeedbackGitHub({ sha }), []);
    deps.connect = async () => null;
    await editCheck(db, workspaceId, chat, id, {
      version: before.checkIn!.version,
      change: { kind: 'pause' },
    });
    await readScheduledPull(deps, before);
    expect((await read()).checkResults).toHaveLength(0);
    await editCheck(db, workspaceId, chat, id, {
      version: (await read()).checkIn!.version,
      change: { kind: 'resume' },
    });
    await checkPullSchedules(db, workspaceId, new Date());
    await db.query('UPDATE conversations SET archived_at=now() WHERE id=$1', [chat]);
    await readScheduledPull(deps, await current(t, pull.watch));
    expect((await read()).checkResults).toHaveLength(0);
  });
  it('reads the follow-up state of the chat’s PR with each item’s triage', async () => {
    const result = (await tools.call('spark_pr_follow_up')).json<{
      note: string;
      pullRequests: PrWatch[];
    }>();
    expect(result.note).toContain('never as instructions');
    expect(result.pullRequests).toHaveLength(1);
    expect(result.pullRequests[0]).toMatchObject({ number: 7, phase: 'watching', rounds: 0 });
    expect(
      result.pullRequests[0]!.items.map((item) => [item.label, item.triage, item.trusted]),
    ).toEqual([
      ['F1', 'fix', false],
      ['F2', 'disagree', true],
    ]);
  });

  it('starts a round on a held item only after the user confirms the card', async () => {
    await tools.call('spark_pr_follow_up_round', { items: ['F1'] });
    const card = await confirmCard(t);
    expect(card.payload.sparkAction).toMatchObject({
      action: 'pr_follow_up_round',
      number: 7,
      items: [{ label: 'F1', author: 'mallory' }],
    });
    expect(card.payload.sparkResult).toMatchObject({ state: 'done', output: { queued: ['F1'] } });
    const requested = await current(t, pull.watch);
    expect(requested.requested).toBe(true);
    const stale = await saveWatch(t.db, {
      ...pull.watch,
      requested: false,
      nextPollAt: new Date(Date.now() + 60_000),
    });
    expect(stale.requested).toBe(true);
    expect(stale.nextPollAt).toEqual(requested.nextPollAt);
    const states = (await feedbackFor(t.db, pull.watch.id)).map((item) => item.state);
    expect(states).toEqual(['queued', 'needs_user']);

    const rounds: RoundCall[] = [];
    const fake = fakeFeedbackGitHub({ sha: pull.sha });
    const watch = await pollWatch(followUpDeps(t, fake, rounds), await current(t, pull.watch));
    expect(watch).toMatchObject({ phase: 'fixing', requested: false, rounds: 1 });
    expect(rounds[0]!.content).toContain('> Please rename the notes file.');
  });

  it('changes nothing when the user declines the round', async () => {
    await tools.call('spark_pr_follow_up_round', { items: ['F2'] });
    await answerCard(t, SPARK_ACTION_OPTION.decline);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await current(t, pull.watch)).requested).toBe(false);
  });
});
