import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spendReport } from '../src/analytics/report.ts';
import { resolveWindow } from '../src/analytics/window.ts';
import { refreshOutcome } from '../src/outcomes/record.ts';
import { sweepOutcomes } from '../src/outcomes/sweep.ts';
import type { Queryable } from '../src/persistence/db.ts';
import { savePull, trackPull, type TrackTarget } from '../src/persistence/tracked-pulls.ts';
import { endedPull, withFacts } from '../src/pr-tracking/status.ts';
import { seedConversation, seedTurn } from './outcome-seed.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);
const HOUR_MS = 3_600_000;

interface Merge {
  conversationId: string;
  number: number;
  openedAt: Date;
  mergedAt: Date;
  via?: TrackTarget['via'];
  runId?: string | null;
}

async function mergePull(merge: Merge) {
  const tracked = await trackPull(t.db, {
    host: 'github.com',
    owner: 'pantry',
    repo: 'api',
    number: merge.number,
    workspaceId: t.workspaceId,
    conversationId: merge.conversationId,
    taskId: null,
    url: `https://github.com/pantry/api/pull/${merge.number}`,
    branch: `spark/${merge.number}`,
    via: merge.via ?? 'agent',
    by: 'claude',
    runId: merge.runId ?? null,
    outside: false,
    followUp: false,
  });
  const read = withFacts(tracked!.pull, {
    state: 'merged',
    draft: false,
    headSha: 'abc',
    title: `Change ${merge.number}`,
    head: `spark/${merge.number}`,
    base: 'main',
    author: 'someone',
    createdAt: merge.openedAt.toISOString(),
    mergedAt: merge.mergedAt.toISOString(),
    additions: 1,
    deletions: 1,
    mergeState: null,
    requestedReviewers: [],
  });
  await savePull(t.db, endedPull(read, 'merged'));
}

async function pricedTurn(conversationId: string, hours: number, costUsd: number) {
  const runId = await seedTurn(t.db, conversationId, { createdAt: hoursAgo(hours) });
  await t.db.query('UPDATE runs SET cost_usd = $2 WHERE id = $1', [runId, costUsd]);
  return runId;
}

const deliveryOf = async (range: '7d' | '30d' = '7d') =>
  (await spendReport(t.db, t.workspaceId, resolveWindow({ range }, 'UTC')!)).delivery;

describe('merged pull requests in analytics', () => {
  it('uses GitHub’s own times and the work since the previous merge', async () => {
    const chat = await seedConversation(t.db, t.workspaceId);
    await pricedTurn(chat, 50, 2);
    await mergePull({
      conversationId: chat,
      number: 1,
      openedAt: hoursAgo(49),
      mergedAt: hoursAgo(40),
    });
    await pricedTurn(chat, 30, 1);
    await pricedTurn(chat, 29, 0.5);
    await mergePull({
      conversationId: chat,
      number: 2,
      openedAt: hoursAgo(28),
      mergedAt: hoursAgo(20),
    });
    await pricedTurn(chat, 10, 9);

    const report = await deliveryOf();
    expect(report).toMatchObject({ merged: 2, priced: 2, costPerPullUsd: 1.75 });
    expect(report.pulls.map((pull) => [pull.number, pull.costUsd])).toEqual([
      [2, 1.5],
      [1, 2],
    ]);
    expect(report.pulls[0]!.workMs! / HOUR_MS).toBeCloseTo(10, 1);
    expect(report.pulls[0]!.openMs / HOUR_MS).toBeCloseTo(8, 1);
  });

  it('starts the request at the first message the user sent, and prices all the work', async () => {
    const chat = await seedConversation(t.db, t.workspaceId);
    const followUp = await pricedTurn(chat, 10, 1);
    await t.db.query("UPDATE runs SET source = 'pr_follow_up' WHERE id = $1", [followUp]);
    const typed = await pricedTurn(chat, 5, 2);
    const merge = { conversationId: chat, number: 1, openedAt: hoursAgo(4.5) };
    await mergePull({ ...merge, mergedAt: hoursAgo(4) });

    const [pull] = (await deliveryOf()).pulls;
    expect(pull!.workMs! / HOUR_MS).toBeCloseTo(1, 1);
    expect(pull!.costUsd).toBe(3);

    await t.db.query("UPDATE runs SET source = 'pr_follow_up' WHERE id = $1", [typed]);
    const automated = await deliveryOf();
    expect(automated).toMatchObject({ merged: 1, costPerPullUsd: 3, medianWorkMs: null });
    expect(automated.pulls[0]!.workMs).toBeNull();
  });

  it('leaves out linked and adopted pull requests and merges outside the range', async () => {
    const chat = await seedConversation(t.db, t.workspaceId);
    await pricedTurn(chat, 24 * 20, 2);
    for (const [number, via] of [
      [1, 'linked'],
      [2, 'adopted'],
    ] as const) {
      await mergePull({
        conversationId: chat,
        number,
        via,
        openedAt: hoursAgo(5),
        mergedAt: hoursAgo(4),
      });
    }
    await mergePull({
      conversationId: chat,
      number: 3,
      openedAt: hoursAgo(24 * 19),
      mergedAt: hoursAgo(24 * 18),
    });
    expect((await deliveryOf()).merged).toBe(0);
    expect((await deliveryOf('30d')).pulls.map((pull) => pull.number)).toEqual([3]);
  });

  it('never counts another workspace', async () => {
    const chat = await seedConversation(t.db, t.workspaceId);
    await mergePull({
      conversationId: chat,
      number: 1,
      openedAt: hoursAgo(5),
      mergedAt: hoursAgo(4),
    });
    const report = await spendReport(t.db, randomUUID(), resolveWindow({ range: '7d' }, 'UTC')!);
    expect(report.delivery.merged).toBe(0);
  });
});

describe('the merge signal', () => {
  const signalsOf = async (runId: string) =>
    (
      await t.db.query<{ kind: string; at: Date }>(
        "SELECT kind, at FROM outcome_signals WHERE run_id = $1 AND kind = 'pr_merged'",
        [runId],
      )
    ).rows;

  it('reaches a settled turn once, at the time of the merge', async () => {
    const chat = await seedConversation(t.db, t.workspaceId);
    const runId = await seedTurn(t.db, chat, { createdAt: hoursAgo(24 * 40) });
    await sweepOutcomes(t.db, t.workspaceId);
    expect(await signalsOf(runId)).toEqual([]);

    const mergedAt = hoursAgo(3);
    await mergePull({ conversationId: chat, number: 1, runId, openedAt: hoursAgo(9), mergedAt });
    expect(await sweepOutcomes(t.db, t.workspaceId)).toBe(1);
    expect(await signalsOf(runId)).toEqual([{ kind: 'pr_merged', at: mergedAt }]);
    const { rows } = await t.db.query<{ reasons: { label: string }[] }>(
      'SELECT reasons FROM task_outcomes WHERE run_id = $1',
      [runId],
    );
    expect(rows[0]!.reasons.map((reason) => reason.label)).toContain('The pull request was merged');
    expect(await sweepOutcomes(t.db, t.workspaceId)).toBe(0);
  });

  it('is scored by the next sweep when saving the score failed', async () => {
    const chat = await seedConversation(t.db, t.workspaceId);
    const runId = await seedTurn(t.db, chat, { createdAt: hoursAgo(24 * 40) });
    await sweepOutcomes(t.db, t.workspaceId);
    await mergePull({
      conversationId: chat,
      number: 1,
      runId,
      openedAt: hoursAgo(9),
      mergedAt: hoursAgo(3),
    });
    const failing: Queryable = {
      query: ((text: string, values?: unknown[]) =>
        text.includes('SET score')
          ? Promise.reject(new Error('score not saved'))
          : t.db.query(text, values)) as Queryable['query'],
    };
    await expect(refreshOutcome(failing, t.workspaceId, runId)).rejects.toThrow('score not saved');
    expect(await signalsOf(runId)).toHaveLength(1);

    expect(await sweepOutcomes(t.db, t.workspaceId)).toBe(1);
    const { rows } = await t.db.query<{ reasons: { label: string }[]; settled_at: Date | null }>(
      'SELECT reasons, settled_at FROM task_outcomes WHERE run_id = $1',
      [runId],
    );
    expect(rows[0]!.reasons.map((reason) => reason.label)).toContain('The pull request was merged');
    expect(rows[0]!.settled_at).not.toBeNull();
    expect(await sweepOutcomes(t.db, t.workspaceId)).toBe(0);
  });
});
