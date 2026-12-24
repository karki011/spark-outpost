import { randomUUID } from 'node:crypto';
import { createConversation } from '../src/persistence/conversations.ts';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { feedbackFor } from '../src/persistence/pr-watches.ts';
import { startRoundWith } from '../src/pr-follow-up/deps.ts';
import { savePull, trackPull } from '../src/persistence/tracked-pulls.ts';
import { readScheduledPull, checkPullSchedules, editCheck } from '../src/pr-tracking/check-ins.ts';
import { updateProfile } from '../src/persistence/setup.ts';
import { watchView } from '../src/pr-follow-up/view.ts';
import { pollWatch } from '../src/pr-follow-up/poller.ts';
import { QUIET_LINE } from '../src/pr-follow-up/rounds.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { trackOpenPull } from '../src/pr-tracking/status.ts';
import { prFollowUpSettings } from '../src/persistence/pr-settings.ts';
import {
  fakeConnection,
  fakeFeedbackGitHub,
  type FakeFeedbackGitHub,
} from './fake-github-feedback.ts';
import {
  current,
  finishedRun,
  followUpDeps,
  openPull,
  setReply,
  startFakeWorker,
  type OpenPull,
  type RoundCall,
} from './pr-follow-up-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let base: string;
let worker: Worker;
let fake: FakeFeedbackGitHub;
let rounds: RoundCall[];
let pull: OpenPull;

const rabbit = { login: 'coderabbitai[bot]' };
const copilot = { login: 'copilot[bot]' };

const botComment = (id: number, user = rabbit, line = 1) => ({
  id,
  user,
  body: 'Handle the empty list here.',
  path: 'notes.txt',
  line,
});

beforeAll(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'spark-pr-bots-')));
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

beforeEach(async (context) => {
  t = await createTestDb();
  worker = startFakeWorker(t);
  pull = await openPull(t, base, context.task.id);
  fake = fakeFeedbackGitHub({ sha: pull.sha });
  rounds = [];
});

afterEach(async () => {
  await worker.stop();
  await t.cleanup();
});

const deps = () => followUpDeps(t, fake, rounds);
const poll = async () => pollWatch(deps(), await current(t, pull.watch));

async function roundEnds(reply: string) {
  const round = rounds.at(-1)!;
  await finishedRun(t, round.runId);
  await setReply(t, round.runId, reply);
  return poll();
}

describe('review bots to act on', { timeout: 60_000 }, () => {
  it('acts on a listed bot like a reviewer and leaves an unlisted bot as Not acted on', async () => {
    await updateProfile(t.db, t.workspaceId, { prFollowUpBots: ['CodeRabbitAI[bot]'] });
    fake.pull.reviewComments = [botComment(21), botComment(22, copilot, 2)];
    const watch = await poll();
    expect(watch.phase).toBe('fixing');
    expect(rounds).toHaveLength(1);
    expect(rounds[0]!.content).toContain('review comment by coderabbitai[bot]');
    expect(rounds[0]!.content).not.toContain('copilot[bot]');
    const items = await feedbackFor(t.db, pull.watch.id);
    expect(items.map((item) => [item.author, item.trusted, item.state])).toEqual([
      ['coderabbitai[bot]', true, 'in_round'],
      ['copilot[bot]', false, 'held'],
    ]);
  });

  it('hands a listed bot that repeats a pushed-back request to the user, not another round', async () => {
    await updateProfile(t.db, t.workspaceId, { prFollowUpBots: ['coderabbitai[bot]'] });
    fake.pull.reviewComments = [botComment(21)];
    await poll();
    await roundEnds('[F1] pushed back: The caller already rejects an empty list.');
    expect(fake.posted).toHaveLength(1);
    fake.pull.reviewComments = [botComment(21), botComment(23)];
    const watch = await poll();
    expect(rounds).toHaveLength(1);
    expect(watch.phase).toBe('needs_you');
    const repeated = (await feedbackFor(t.db, pull.watch.id)).find(
      (item) => item.githubId === '23',
    );
    expect(repeated?.state).toBe('needs_user');
  });
});

describe('no round cap: a round that changes nothing stops follow-up', { timeout: 60_000 }, () => {
  it('stops after a round with no push and no reply, through duplicates and a restart', async () => {
    fake.pull.reviewComments = [{ ...botComment(21), user: { login: 'alice' } }];
    await poll();
    const quiet = await roundEnds('[F1] left for you: This changes the scope of the task.');
    expect(quiet).toMatchObject({ quietHead: pull.sha, phase: 'needs_you' });
    expect(quiet.doing).toContain(QUIET_LINE);
    expect((await watchView(t.db, quiet)).quiet).toBe(true);

    const again = await poll();
    expect(again.quietHead).toBe(pull.sha);
    expect(again.doing).toBe(QUIET_LINE);
    expect(rounds).toHaveLength(1);

    const restarted = await current(t, pull.watch);
    expect(restarted.quietHead).toBe(pull.sha);
    expect((await pollWatch(deps(), restarted)).quietHead).toBe(pull.sha);
    expect(rounds).toHaveLength(1);
  });

  it('starts again on new review activity', async () => {
    fake.pull.reviewComments = [{ ...botComment(21), user: { login: 'alice' } }];
    await poll();
    await roundEnds('[F1] left for you: This changes the scope of the task.');
    fake.pull.issueComments = [{ id: 31, user: { login: 'alice' }, body: 'Please add a test.' }];
    const resumed = await poll();
    expect(resumed).toMatchObject({ phase: 'fixing', quietHead: null, rounds: 2 });
    expect(rounds).toHaveLength(2);
  });

  it('wakes on a new head even with nothing new to fix', async () => {
    fake.pull.reviewComments = [{ ...botComment(21), user: { login: 'alice' } }];
    await poll();
    await roundEnds('[F1] left for you: This changes the scope of the task.');
    fake.pull.sha = 'f'.repeat(40);
    const woken = await poll();
    expect(woken.quietHead).toBeNull();
    expect(woken.doing).not.toContain(QUIET_LINE);
  });
});

describe('reviewers already on the pull request', { timeout: 60_000 }, () => {
  it('collects requested people and teams and who reviewed, and keeps them after they leave', async () => {
    fake.pull.requestedReviewers = [{ login: 'Bob' }];
    fake.pull.requestedTeams = [{ slug: 'core' }];
    fake.pull.reviews = [{ id: 41, user: rabbit, body: '', state: 'COMMENTED' }];
    await poll();
    expect((await current(t, pull.watch)).knownReviewers).toEqual([
      'acme/core',
      'bob',
      'coderabbitai[bot]',
    ]);
    fake.pull.requestedReviewers = [];
    fake.pull.requestedTeams = [];
    await poll();
    expect((await current(t, pull.watch)).knownReviewers).toEqual([
      'acme/core',
      'bob',
      'coderabbitai[bot]',
    ]);
  });

  it('tells the round agent who it may ask again and how to update a conflicting branch', async () => {
    fake.pull.requestedReviewers = [{ login: 'bob' }];
    fake.pull.mergeableState = 'dirty';
    fake.pull.baseRef = 'main';
    fake.pull.reviewComments = [{ ...botComment(21), user: { login: 'alice' } }];
    await poll();
    expect(rounds[0]!.content).toContain('re-request review on PR #7 from reviewers already on it');
    expect(rounds[0]!.content).toContain('(bob)');
    expect(rounds[0]!.content).toContain('merge conflicts between this branch and main');
  });
});

describe('PR goals', { timeout: 60_000 }, () => {
  const target = 'github.com/acme/widgets';
  const score = { bot: rabbit.login, minimum: 5 };
  const green = () => {
    fake.pull.checkRuns = [{ id: 33, name: 'ci', status: 'completed', conclusion: 'success' }];
  };
  it.each([true, false])(
    'defers actions if the cap changes during GitHub reads (was capped: %s)',
    async (capped) => {
      green();
      const setCap = (enabled: boolean) =>
        updateProfile(t.db, t.workspaceId, {
          prGoalEdit: { target, goal: enabled ? { score: null, cap: 1 } : null },
        });
      if (capped) await setCap(true);
      await t.db.query('UPDATE pr_watches SET rounds=1 WHERE id=$1', [pull.watch.id]);
      const previous = await current(t, pull.watch);
      fake.pull.reviewComments = [botComment(20, { login: 'alice' })];
      const request = fake.request;
      fake.request = async (...args) => {
        fake.request = request;
        await setCap(!capped);
        return request(...args);
      };
      await poll();
      expect(rounds).toHaveLength(0);
      expect((await feedbackFor(t.db, pull.watch.id)).map((i) => i.state)).toEqual(['queued']);
      await expect(
        startRoundWith(t.db, previous, 'Stale round', { provider: 'fake' }),
      ).rejects.toThrow('goal changed');
      await poll();
      expect(rounds).toHaveLength(capped ? 1 : 0);
      expect((await feedbackFor(t.db, pull.watch.id))[0]?.state).toBe(
        capped ? 'in_round' : 'needs_user',
      );
    },
  );
  it('rolls back the run if recording the round fails before commit', async () => {
    const before = await current(t, pull.watch);
    let id = '';
    await expect(
      startRoundWith(t.db, before, 'Round 1', { provider: 'fake' }, async (client, runId) => {
        id = runId;
        await savePull(client, { ...before, rounds: 1, roundRunId: runId, phase: 'fixing' });
        throw new Error('write interrupted');
      }),
    ).rejects.toThrow('write interrupted');
    expect((await t.db.query('SELECT id FROM runs WHERE id=$1', [id])).rowCount).toBe(0);
    expect((await current(t, pull.watch)).rounds).toBe(0);
  });
  it('rejects a prior owner when a new chat adopts a watch', async () => {
    const previous = await current(t, pull.watch);
    const successor = await createConversation(t.db, t.workspaceId, randomUUID());
    const tracked = await trackPull(t.db, {
      ...previous,
      conversationId: successor.id,
      taskId: null,
      via: 'adopted',
      by: null,
      runId: null,
      followUp: false,
    });
    expect(tracked?.pull.goalGeneration).not.toBe(previous.goalGeneration);
    await expect(startRoundWith(t.db, previous, 'Old owner', { provider: 'fake' })).rejects.toThrow(
      'goal changed',
    );
    const late = await savePull(t.db, { ...previous, nextPollAt: new Date(Date.now() + 86400000) });
    expect(late.conversationId).toBe(successor.id);
    expect(late.nextPollAt).toEqual(tracked?.pull.nextPollAt);
    expect(late.followUp).toBe(false);
  });
  it('invalidates an in-flight poll of a closed PR that reopens under a new goal', async () => {
    green();
    await t.db.query("UPDATE pr_watches SET pr_state='closed',phase='done' WHERE id=$1", [
      pull.watch.id,
    ]);
    const closed = await current(t, pull.watch);
    await updateProfile(t.db, t.workspaceId, {
      prFollowUpBots: [rabbit.login],
      prGoalEdit: { target, goal: { score, cap: null } },
    });
    const reopened = await savePull(t.db, {
      ...closed,
      prState: 'open',
      phase: 'watching',
      cleanSince: new Date(),
      cleanHeadSha: pull.sha,
    });
    expect(reopened.goalGeneration).not.toBe(closed.goalGeneration);
    expect(reopened.cleanSince).toBeNull();
  });
  it('reads late verdicts without a score goal and keeps check observations on page two failure', async () => {
    green();
    const seen = await poll();
    const request = fake.request;
    const pages: number[] = [];
    let fail = false;
    fake.request = async (...args) => {
      if (args[1].includes('/reviews?')) {
        const page = Number(new URL(args[1], 'https://example.org').searchParams.get('page') ?? 1);
        pages.push(page);
        if (fail && page === 2) throw new Error('page two failed');
      }
      return request(...args);
    };
    fake.pull.reviews = Array.from({ length: 100 }, (_, i) => ({
      id: i + 1,
      user: rabbit,
      state: 'COMMENTED',
      body: 'Score: 5/5',
      commit_id: pull.sha,
    }));
    const settings = await prFollowUpSettings(t.db, t.workspaceId);
    const connection = fakeConnection(fake);
    fake.pull.reviews.push({
      id: 101,
      user: rabbit,
      state: 'CHANGES_REQUESTED',
      body: 'Please revise',
      commit_id: pull.sha,
    });
    const full = await trackOpenPull(connection, seen, settings, null);
    expect(full.review).toBe('changes_requested');
    expect(full.details.reviewers).toMatchObject([
      { user: rabbit.login, state: 'changes_requested' },
    ]);
    expect(pages).toEqual([1, 2]);
    fail = true;
    expect((await trackOpenPull(connection, seen, settings, null)).checks).toBe('passing');
    expect(pages).toEqual([1, 2, 1, 2]);
    const guarded = await trackOpenPull(
      connection,
      seen,
      { ...settings, bots: new Set([rabbit.login]), goals: { [target]: { score, cap: null } } },
      null,
    );
    expect(pages).toEqual([1, 2, 1, 2, 1, 2]);
    expect(guarded.checks).toBe('passing');
    expect(guarded.details.goal?.score?.actual).toBeNull();
  });
  it('rejects stale results and reads later reviews in a scheduled check', async () => {
    green();
    const before = await poll();
    expect(before.cleanSince).toBeTruthy();
    await editCheck(t.db, t.workspaceId, pull.conversationId, pull.watch.id, {
      version: null,
      change: {
        kind: 'save',
        plan: {
          head: pull.sha,
          timing: { kind: 'once', at: new Date(Date.now() + 300000).toISOString() },
          lookout: true,
        },
      },
    });
    const due = new Date(Date.now() + 600000);
    await checkPullSchedules(t.db, t.workspaceId, due);
    const checking = await current(t, pull.watch);
    expect(checking.checkIn?.requested).toBeTruthy();
    await updateProfile(t.db, t.workspaceId, {
      prFollowUpBots: [rabbit.login],
      prGoalEdit: { target, goal: { score, cap: null } },
    });
    const invalidated = await current(t, pull.watch);
    const late = await savePull(t.db, { ...checking, nextPollAt: new Date(Date.now() + 86400000) });
    expect(late.cleanSince).toBeNull();
    expect(late.nextPollAt).toEqual(invalidated.nextPollAt);
    const scheduled = { ...deps(), now: () => due };
    fake.pull.reviews = Array.from({ length: 101 }, (_, i) => ({
      id: i + 1,
      state: 'COMMENTED',
      user: rabbit,
      body: i === 100 ? 'Score: 5/5' : 'Score: 2/5',
      commit_id: pull.sha,
    }));
    await readScheduledPull(scheduled, checking);
    expect((await current(t, pull.watch)).details.goal).toBeUndefined();
    await readScheduledPull(scheduled, late);
    expect((await current(t, pull.watch)).details.goal?.score?.actual).toBe(5);
  });
  it('uses only the listed bot on the current head, including after reload', async () => {
    green();
    await updateProfile(t.db, t.workspaceId, {
      prFollowUpBots: [rabbit.login],
      prGoalEdit: { target, goal: { score, cap: null } },
    });
    const review = (id: number, value: number, commit_id = pull.sha) => ({
      id,
      user: rabbit,
      commit_id,
      state: 'COMMENTED',
      body: 'Confidence Score: ' + value + '/5',
    });
    fake.pull.reviews = [review(2, 5, 'older'), review(3, 4), { ...review(4, 5), user: copilot }];
    await poll();
    const low = await watchView(t.db, await current(t, pull.watch));
    expect(low).toMatchObject({ clean: false, score: { ...score, actual: 4 } });
    expect(low.closing).toBeUndefined();
    const quiet = await watchView(t.db, { ...(await current(t, pull.watch)), quietHead: pull.sha });
    expect(quiet.closing).toMatchObject({
      ready: false,
      capped: false,
      reasons: [expect.stringContaining('4/5')],
    });
    fake.pull.reviews.push(review(5, 5));
    await poll();
    const ready = await watchView(t.db, await current(t, pull.watch));
    expect(ready).toMatchObject({
      clean: true,
      score: { ...score, actual: 5 },
      closing: { ready: true, remaining: [] },
    });
    expect((await watchView(t.db, await poll())).closing).toEqual(ready.closing);
    fake.pull.sha = 'newer';
    expect(await watchView(t.db, await poll())).toMatchObject({
      clean: false,
      score: { ...score, actual: null },
    });
    expect(rounds).toHaveLength(0);
  });
  it('stops at the round limit, including branch updates, and hands open feedback to the user', async () => {
    green();
    await updateProfile(t.db, t.workspaceId, {
      prGoalEdit: { target, goal: { score: null, cap: 3 } },
    });
    await t.db.query('UPDATE pr_watches SET rounds=3 WHERE id=$1', [pull.watch.id]);
    fake.pull.reviewComments = [botComment(20, { login: 'alice' })];
    fake.pull.mergeableState = 'dirty';
    fake.pull.baseRef = 'main';
    await poll();
    const view = await watchView(t.db, await poll());
    expect(view).toMatchObject({
      phase: 'needs_you',
      rounds: 3,
      items: [{ state: 'needs_user' }],
      closing: { ready: false, remaining: [expect.stringContaining('empty list')] },
    });
    expect(view.closing?.reasons).toContain('Open review threads');
    expect(rounds).toHaveLength(0);
  });
  it('requires a listed bot, allows opting out for a PR and restores inheritance', async () => {
    green();
    const goal = { score, cap: null };
    await expect(
      updateProfile(t.db, t.workspaceId, { prGoalEdit: { target, goal } }),
    ).rejects.toThrow('List this review bot');
    await updateProfile(t.db, t.workspaceId, {
      prFollowUpBots: [rabbit.login],
      prGoalEdit: { target, goal },
    });
    await updateProfile(t.db, t.workspaceId, {
      prGoalEdit: { target: target + '#7', goal: { score: null, cap: null } },
    });
    expect((await watchView(t.db, await poll())).clean).toBe(true);
    await updateProfile(t.db, t.workspaceId, { prGoalEdit: { target: target + '#7', goal: null } });
    expect((await watchView(t.db, await poll())).clean).toBe(false);
  });
});
