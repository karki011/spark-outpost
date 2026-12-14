import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { memoryImpactSchema } from '@spark-outpost/contracts';
import { createTestApp, LOCAL_HEADERS } from './app-support.ts';
import { seedAnalyticsTurn, seedProjectChat } from './analytics-seed.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let app: ReturnType<typeof createTestApp>;
let chat: string;

beforeEach(async () => {
  t = await createTestDb();
  app = createTestApp(t);
  chat = await seedProjectChat(t.db, t.workspaceId, 'Orchard');
});
afterEach(async () => {
  await t.cleanup();
});

const url =
  '/api/analytics/memory-impact?range=custom&from=2025-03-08&to=2025-03-10&tz=America/New_York';

async function report(query = '') {
  const result = await request(app)
    .get(url + query)
    .set(LOCAL_HEADERS)
    .expect(200);
  return memoryImpactSchema.parse(result.body);
}

async function record(id: string, chars: number, projectId: string | null = null) {
  await t.db.query('UPDATE runs SET memory_delivery=$2,context_used=320 WHERE id=$1', [
    id,
    {
      aboutMe: 0,
      spark: 0,
      learned: 0,
      camp: chars ? 1 : 0,
      campKinds: chars ? ['manager'] : [],
      chars,
      projectId,
    },
  ]);
}

describe('Memory impact', () => {
  it('compares equal calendar periods across DST and distinguishes untracked and empty turns', async () => {
    for (let i = 0; i < 40; i++) {
      const id = await seedAnalyticsTurn(t.db, {
        conversationId: chat,
        createdAt: new Date(
          Date.parse(i < 20 ? '2025-03-07T05:00Z' : '2025-03-09T05:00Z') + i * 60000,
        ),
        verdict: i < 3 ? 'bad' : 'good',
        signals: i < 3 ? ['correction'] : [],
        costUsd: i < 20 ? 1 : 0.5,
      });
      if (i >= 20) await record(id, i % 2 === 0 ? 90 : 0);
    }
    const data = await report();
    expect(data.firstDay).toBe('2025-03-09');
    expect(data.before).toMatchObject({
      from: '2025-03-07',
      to: '2025-03-08',
      turns: 20,
      observed: 0,
      withMemory: 0,
      correctionRate: 0.15,
      loopRate: 0.15,
      meanUsd: 1,
      meanContext: null,
    });
    expect(data.after).toMatchObject({
      from: '2025-03-09',
      to: '2025-03-10',
      observed: 20,
      withMemory: 10,
      meanUsd: 0.5,
      meanDurationMs: 40000,
      meanContext: 320,
      correctionRate: 0,
      loopRate: 0,
    });
    expect(data.examples).toHaveLength(5);
    expect(data.examples[0]).toMatchObject({
      conversationId: chat,
      at: '2025-03-09T05:38:00.000Z',
      campKinds: ['manager'],
    });
  });
  it('keeps the original anchor across date changes and limits scope without exposing other chats', async () => {
    const spark = randomUUID();
    await t.db.query('INSERT INTO teammates (id,workspace_id,name) VALUES ($1,$2,$3)', [
      spark,
      t.workspaceId,
      'Juniper',
    ]);
    const camp = (await report()).camps[0]!.id;
    for (const day of ['01', '10']) {
      const id = await seedAnalyticsTurn(t.db, {
        conversationId: chat,
        createdAt: new Date('2025-03-' + day + 'T12:00Z'),
      });
      await record(id, 100, camp);
      await t.db.query('UPDATE runs SET acting_teammate_id=$1 WHERE id=$2', [spark, id]);
    }
    const data = await report('&campId=' + camp + '&sparkId=' + spark + '&provider=claude');
    expect(data.before).toMatchObject({ from: '2025-02-26', to: '2025-02-28' });
    expect(data.after).toMatchObject({ turns: 1, correctionRate: null, meanDurationMs: null });
    expect(data.examples).toHaveLength(1);
    for (const query of [
      '&provider=codex',
      '&campId=' + randomUUID(),
      '&sparkId=' + randomUUID(),
    ]) {
      expect(await report(query)).toMatchObject({
        firstDay: null,
        after: null,
        before: null,
        examples: [],
        providers: ['claude'],
      });
    }
    await request(app)
      .get(url + '&campId=bad')
      .set(LOCAL_HEADERS)
      .expect(400);
  });
  it('leaves history unknown without delivery evidence and drops examples with the chat', async () => {
    const id = await seedAnalyticsTurn(t.db, {
      conversationId: chat,
      createdAt: new Date('2025-03-09T18:00Z'),
    });
    expect((await report()).firstDay).toBeNull();
    await record(id, 0);
    expect((await report()).firstDay).toBeNull();
    await record(id, 80);
    expect((await report()).examples).toHaveLength(1);
    await t.db.query('DELETE FROM conversations WHERE id=$1', [chat]);
    expect(await report()).toMatchObject({ examples: [], firstDay: null });
  });
});

it('counts child cost, breaks loops at excluded turns and leaves untracked corrections unknown', async () => {
  for (let i = 0; i < 22; i++) {
    const id = await seedAnalyticsTurn(t.db, {
      conversationId: chat,
      createdAt: new Date(Date.parse('2025-03-09T10:00Z') + i * 60000),
      provider: i === 1 || i === 3 ? 'codex' : 'claude',
      costUsd: 1,
      crew: [{ role: 'builder', provider: 'claude', model: 'sample', costUsd: 2 }],
      ...(i === 0 || i === 2 || i === 4 ? { verdict: 'bad', signals: ['correction'] } : {}),
    });
    await record(id, 100);
  }
  expect((await report('&provider=claude')).after).toMatchObject({
    turns: 20,
    meanUsd: 3,
    correctionRate: null,
    loopRate: 0,
  });
});
