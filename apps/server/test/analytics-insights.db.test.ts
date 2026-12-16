import { recordRunMetrics } from '../src/workflow/run-metadata.ts';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { analyticsInsightsSchema } from '@spark-outpost/contracts';
import { createTestApp, LOCAL_HEADERS } from './app-support.ts';
import { seedAnalyticsTurn, seedProjectChat } from './analytics-seed.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let app: ReturnType<typeof createTestApp>;

beforeEach(async () => {
  t = await createTestDb();
  app = createTestApp(t);
});

afterEach(async () => {
  await t.cleanup();
});

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

async function insights() {
  const response = await request(app).get('/api/analytics/insights?range=7d').set(LOCAL_HEADERS);
  expect(response.status).toBe(200);
  return analyticsInsightsSchema.parse(response.body);
}

async function seedCachedTurn(
  chat: string,
  minutes: number,
  firstWrite: number,
  corrected: boolean,
) {
  const at = minutesAgo(minutes);
  const runId = await seedAnalyticsTurn(t.db, {
    conversationId: chat,
    createdAt: at,
    model: 'claude-sonnet-5',
    costUsd: 0.2,
    approvals: [{ kind: 'execute', waitMs: 30_000 }],
    ...(corrected ? { verdict: 'bad' as const, signals: ['correction' as const] } : {}),
  });
  await t.db.query(
    `UPDATE runs SET used_effort = 'high', context_used = 150000, context_size = 200000,
       cached_write_tokens = $2 WHERE id = $1`,
    [runId, firstWrite],
  );
  await t.db.query(
    `INSERT INTO run_prompt_cache (run_id, first_key, first_write, last_key, last_context, last_at,
       model, ttl_seconds) VALUES ($1, 'a', $2, 'b', 100000, $3, 'claude-sonnet-5', 300)`,
    [runId, firstWrite, at],
  );
  return runId;
}

describe('GET /api/analytics/insights', () => {
  it('groups recorded first output by provider and wire version, skipping older turns', async () => {
    const chat = await seedProjectChat(t.db, t.workspaceId, 'timings');
    await seedAnalyticsTurn(t.db, { conversationId: chat, createdAt: minutesAgo(30) });
    for (const [provider, acpVersion, firstOutputMs] of [
      ['claude', 1, 102],
      ['claude', 1, 500],
      ['claude', 2, 330],
      ['codex', 2, 500],
    ] as const) {
      const runId = await seedAnalyticsTurn(t.db, {
        conversationId: chat,
        provider,
        createdAt: minutesAgo(2),
      });
      await recordRunMetrics(t.db, runId, {
        durationMs: 801,
        toolCallCount: 1,
        acpVersion,
        firstOutputMs,
      });
    }
    expect((await insights()).responseTimes).toEqual([
      { provider: 'claude', version: 1, count: 2, medianMs: 301 },
      { provider: 'claude', version: 2, count: 1, medianMs: 330 },
      { provider: 'codex', version: 2, count: 1, medianMs: 500 },
    ]);
  });

  it('answers five rows that wait for data in an empty workspace', async () => {
    const report = await insights();
    expect(report.totalUsd).toBe(0);
    expect(report.insights.map((insight) => insight.id).sort()).toEqual([
      'approval_waits',
      'cache_rebuilds',
      'context_weight',
      'effort',
      'failure_loops',
    ]);
    expect(report.insights.every((insight) => insight.state === 'not_enough_data')).toBe(true);
  });

  it('reads cache records, context, signals and approvals from stored turns', async () => {
    const chat = await seedProjectChat(t.db, t.workspaceId, 'spark-outpost');
    for (let index = 0; index < 22; index += 1) {
      const firstWrite = index === 21 ? 90_000 : 1_000;
      await seedCachedTurn(chat, 600 - index * 20, firstWrite, index >= 5 && index < 8);
    }
    const report = await insights();
    const byId = new Map(report.insights.map((insight) => [insight.id, insight]));
    expect(report.totalUsd).toBeCloseTo(4.4, 6);
    expect(byId.get('cache_rebuilds')).toMatchObject({
      state: 'found',
      sample: 21,
      basis: 'estimated',
      evidence: { rebuilds: 1, tokens: 90_000, afterIdle: 1 },
      chats: [{ conversationId: chat, title: 'spark-outpost', count: 1 }],
    });
    expect(byId.get('context_weight')).toMatchObject({
      state: 'found',
      sample: 22,
      share: 1,
      evidence: { heavyTurns: 22 },
    });
    expect(byId.get('failure_loops')).toMatchObject({
      state: 'found',
      usd: 0.2,
      evidence: { loops: 1, turns: 3, turnsAfterSecond: 1 },
    });
    expect(byId.get('approval_waits')).toMatchObject({
      state: 'found',
      evidence: { cards: 22, allowed: 22, medianWaitMs: 30_000 },
    });
    expect(byId.get('effort')).toMatchObject({ state: 'not_enough_data', evidence: null });
    expect(report.insights[0]!.state).toBe('found');
  });
});
