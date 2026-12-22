import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spendReport } from '../src/analytics/report.ts';
import { resolveWindow } from '../src/analytics/window.ts';
import { refreshOutcome } from '../src/outcomes/record.ts';
import { sweepOutcomes } from '../src/outcomes/sweep.ts';
import type { Db } from '../src/persistence/db.ts';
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
const MERGED = 'The pull request was merged';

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

  it('leaves the cost unknown when part of the work has no price', async () => {
    const conversationId = await seedConversation(t.db, t.workspaceId);
    await pricedTurn(conversationId, 10, 2);
    await seedTurn(t.db, conversationId, { createdAt: hoursAgo(9) });
    await mergePull({ conversationId, number: 1, openedAt: hoursAgo(8), mergedAt: hoursAgo(4) });
    const report = await deliveryOf();
    expect(report).toMatchObject({ merged: 1, priced: 0, costPerPullUsd: null });
    expect(report.pulls[0]!.costUsd).toBeNull();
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

  const scoreOf = async (runId: string) => {
    const { rows } = await t.db.query<{ reasons: { label: string }[]; settled_at: Date | null }>(
      'SELECT reasons, settled_at FROM task_outcomes WHERE run_id = $1',
      [runId],
    );
    return {
      labels: rows[0]!.reasons.map((reason) => reason.label),
      settled: rows[0]!.settled_at !== null,
    };
  };

  async function settledTurn() {
    const conversationId = await seedConversation(t.db, t.workspaceId);
    const runId = await seedTurn(t.db, conversationId, { createdAt: hoursAgo(24 * 40) });
    await refreshOutcome(t.db, t.workspaceId, runId);
    expect((await scoreOf(runId)).settled).toBe(true);
    return { conversationId, runId, number: 1, openedAt: hoursAgo(9), mergedAt: hoursAgo(3) };
  }

  it('reaches a settled turn once, at the time of the merge', async () => {
    const merge = await settledTurn();
    expect(await signalsOf(merge.runId)).toEqual([]);

    await mergePull(merge);
    expect(await sweepOutcomes(t.db, t.workspaceId)).toBe(1);
    expect(await signalsOf(merge.runId)).toEqual([{ kind: 'pr_merged', at: merge.mergedAt }]);
    expect(await scoreOf(merge.runId)).toMatchObject({
      labels: expect.arrayContaining([MERGED]),
      settled: true,
    });
    expect(await sweepOutcomes(t.db, t.workspaceId)).toBe(0);
  });

  it('is scored by the next sweep when saving the score failed', async () => {
    const merge = await settledTurn();
    await mergePull(merge);
    await t.db.query(`CREATE FUNCTION refuse_score() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'score not saved'; END $$`);
    await t.db.query(`CREATE TRIGGER refuse_score BEFORE UPDATE OF score ON task_outcomes
      FOR EACH ROW EXECUTE FUNCTION refuse_score()`);
    try {
      await expect(refreshOutcome(t.db, t.workspaceId, merge.runId)).rejects.toThrow(
        'score not saved',
      );
    } finally {
      await t.db.query('DROP FUNCTION refuse_score CASCADE');
    }
    expect(await signalsOf(merge.runId)).toHaveLength(1);
    expect((await scoreOf(merge.runId)).settled).toBe(false);

    expect(await sweepOutcomes(t.db, t.workspaceId)).toBe(1);
    expect(await scoreOf(merge.runId)).toMatchObject({
      labels: expect.arrayContaining([MERGED]),
      settled: true,
    });
    expect(await sweepOutcomes(t.db, t.workspaceId)).toBe(0);
  });

  it('stays in the score when an older refresh finishes last', async () => {
    const conversationId = await seedConversation(t.db, t.workspaceId);
    const runId = await seedTurn(t.db, conversationId, { createdAt: hoursAgo(24 * 40) });
    let overtaken = false;
    const query = async (text: string, values?: unknown[]) => {
      const result = await t.db.query(text, values);
      if (!overtaken && text.includes('FROM outcome_signals')) {
        overtaken = true;
        await mergePull({
          conversationId,
          runId,
          number: 1,
          openedAt: hoursAgo(9),
          mergedAt: hoursAgo(3),
        });
        await refreshOutcome(t.db, t.workspaceId, runId);
      }
      return result;
    };
    const slow = { query, connect: () => t.db.connect() } as unknown as Db;
    await refreshOutcome(slow, t.workspaceId, runId);
    expect(overtaken).toBe(true);
    expect((await scoreOf(runId)).labels).toContain(MERGED);
  });
});
