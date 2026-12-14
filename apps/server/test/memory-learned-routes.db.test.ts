import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  MEMORY_LEARNING_LIMITS,
  keepMemoryLearnedResponseSchema,
  memoryLearningStateSchema,
  sparkMemoryViewSchema,
  type MemoryLearningState,
} from '@spark-outpost/contracts';
import { createTestApp, localClient } from './app-support.ts';
import { seedWorld, type World } from './memory-preview-support.ts';
import {
  BULLETS,
  SHORT_REPLIES,
  ask,
  askAcrossCamps,
  campChat,
  hoursAfter,
  learningOn,
  reviewAt,
  seedCamps,
  type Camps,
} from './memory-learned-support.ts';
import { waiting } from './memory-suggestions-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let w: World;
let camps: Camps;

beforeEach(async () => {
  t = await createTestDb();
  w = await seedWorld(t.db, t.workspaceId);
  camps = await seedCamps(w);
});

afterEach(async () => {
  await t.cleanup();
});

const api = () => localClient(createTestApp(t));
const recent = (hours: number) => new Date(Date.now() - hours * 3_600_000);
const parsed = (body: unknown): MemoryLearningState => memoryLearningStateSchema.parse(body);

async function teach(client: ReturnType<typeof api>): Promise<MemoryLearningState> {
  await learningOn(t.db, t.workspaceId, recent(100));
  await askAcrossCamps(w, camps, SHORT_REPLIES, recent(60));
  const chat = await campChat(w, camps.web, w.juniper.id);
  for (const hours of [58, 30, 5]) {
    await ask(w, {
      chat,
      text: `${BULLETS} (${hours})`,
      at: recent(hours),
      acting: w.juniper.id,
    });
  }
  await reviewAt(t.db, t.workspaceId, new Date());
  return parsed((await client.get('/api/memory/learning').expect(200)).body);
}

describe('the routes', () => {
  it('start off, with the limits and what the notice names', async () => {
    const state = parsed((await api().get('/api/memory/learning').expect(200)).body);
    expect(state).toMatchObject({
      suggestionsEnabled: false,
      enabled: false,
      limits: MEMORY_LEARNING_LIMITS,
      learned: 0,
      paused: 0,
      full: false,
      entries: [],
    });
  });

  it('refuse the switch without Suggest things to remember or without the notice', async () => {
    const client = api();
    const on = { enabled: true, noticed: true };
    const first = await client.send('put', '/api/memory/learning/setting', on).expect(409);
    expect(first.body).toEqual({ error: 'Turn on Suggest things to remember first.' });
    await client.send('put', '/api/memory/history/setting', { enabled: true }).expect(200);
    await client.send('put', '/api/memory/suggestions/setting', { enabled: true }).expect(200);
    const second = await client
      .send('put', '/api/memory/learning/setting', { enabled: true })
      .expect(409);
    expect(second.body).toEqual({ error: 'Read what leaves this computer, then turn this on.' });
    expect(
      parsed((await client.send('put', '/api/memory/learning/setting', on)).body).enabled,
    ).toBe(true);
    const off = await client.send('put', '/api/memory/learning/setting', { enabled: false });
    expect(parsed(off.body).enabled).toBe(false);
    await client.send('put', '/api/memory/learning/setting', { enabled: 'yes' }).expect(400);
  });

  it('list learned lines with what the user typed, and show a Spark its own', async () => {
    const client = api();
    const state = await teach(client);
    expect(state.entries.map((entry) => [entry.target.kind, entry.text])).toEqual([
      ['about_me', 'Keep replies short.'],
      ['spark', 'Use bullet points for lists.'],
    ]);
    expect(state).toMatchObject({ learned: 2, paused: 0 });
    expect(state.entries[0]!.evidence.map((quote) => quote.quote)).toContain(SHORT_REPLIES);
    expect(await waiting(t.db, t.workspaceId, new Date())).toEqual([]);

    const juniper = await client.get(`/api/teammates/${w.juniper.id}/memory`).expect(200);
    const view = sparkMemoryViewSchema.parse(juniper.body);
    expect(view.learning).toBe(true);
    expect(view.learned.map((entry) => entry.text)).toEqual(['Use bullet points for lists.']);
    const atlas = await client.get(`/api/teammates/${w.atlas.id}/memory`).expect(200);
    expect(sparkMemoryViewSchema.parse(atlas.body).learned).toEqual([]);
  });

  it('undo, keep and remove a learned line, and remove them all', async () => {
    const client = api();
    const state = await teach(client);
    const [aboutMe, spark] = state.entries;

    await client.send('post', `/api/memory/commands/${aboutMe!.operationId}/undo`).expect(200);
    const kept = await client
      .send('post', `/api/memory/learning/${spark!.id}/keep`, { operationId: randomUUID() })
      .expect(200);
    const result = keepMemoryLearnedResponseSchema.parse(kept.body);
    expect(result.result.outcome).toBe('added');
    expect(result.state.entries).toEqual([]);
    const view = await client.get(`/api/teammates/${w.juniper.id}/memory`).expect(200);
    expect(sparkMemoryViewSchema.parse(view.body).lines.map((line) => line.text)).toEqual([
      'Use bullet points for lists',
    ]);

    const gone = { error: 'That learned line is gone.' };
    const missing = randomUUID();
    expect(
      (await client.send('delete', `/api/memory/learning/${missing}`).expect(404)).body,
    ).toEqual(gone);
    await client
      .send('post', `/api/memory/learning/${missing}/keep`, { operationId: randomUUID() })
      .expect(404);
    await client.send('post', `/api/memory/learning/${missing}/keep`, {}).expect(400);
    await client.send('delete', '/api/memory/learning/not-an-id').expect(400);
  });

  it('remove one, then all', async () => {
    const client = api();
    const state = await teach(client);
    const one = await client.send('delete', `/api/memory/learning/${state.entries[0]!.id}`);
    expect(parsed(one.body).entries).toHaveLength(1);
    const all = await client.send('delete', '/api/memory/learning').expect(200);
    expect(parsed(all.body).entries).toEqual([]);
    await askAcrossCamps(w, camps, `${SHORT_REPLIES} from now on`, hoursAfter(recent(4), 0));
    await reviewAt(t.db, t.workspaceId, new Date());
    expect(parsed((await client.get('/api/memory/learning')).body).entries).toEqual([]);
  });
});
