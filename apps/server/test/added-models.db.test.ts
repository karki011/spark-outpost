import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ModelCardsResponse } from '@spark-outpost/contracts';
import { delegationModelsFor } from '../src/delegation-tiers/load.ts';
import { saveCapabilities } from '../src/persistence/chat-settings.ts';
import { createTestApp, ORIGIN, LOCAL_HEADERS } from './app-support.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let app: ReturnType<typeof createTestApp>;

const models = [
  { id: 'gpt-6-sol', label: '6 Sol', description: 'Workhorse' },
  { id: 'gpt-6-luna', label: '6 Luna', description: 'Fast' },
  { id: 'gpt-7-nova', label: '7 Nova', description: 'Unknown to the cards' },
];

const put = (body: object) =>
  request(app)
    .put('/api/model-cards/codex/added')
    .set(LOCAL_HEADERS)
    .set('Origin', ORIGIN)
    .send(body);

function codex(response: ModelCardsResponse) {
  return response.providers.find((entry) => entry.provider.provider === 'codex')!;
}

beforeEach(async () => {
  t = await createTestDb();
  app = createTestApp(t, { fixedRunProvider: null });
  await connectCliProvider(t, 'codex');
  await saveCapabilities(t.db, t.workspaceId, {
    provider: 'codex',
    models,
    efforts: [{ id: 'medium', label: 'Medium', description: null }],
    defaultModel: 'gpt-6-sol',
  });
});

afterEach(async () => {
  await t.cleanup();
});

describe('models the user adds', () => {
  it('moves a model Spark has no facts for out of No card yet, with its size and note', async () => {
    const saved = await put({ model: 'gpt-7-nova', tier: 'top', note: ' Newest flagship ' }).expect(
      200,
    );
    const view = codex(saved.body);
    expect(view.addedModels).toEqual([
      { id: 'gpt-7-nova', label: '7 Nova', tier: 'top', note: 'Newest flagship' },
    ]);
    expect(view.uncardedModels).toEqual([]);
  });

  it('suggests an added model for the slot its size fits and tells the chat’s agent', async () => {
    await put({ model: 'gpt-7-nova', tier: 'top', note: '' }).expect(200);
    expect(await delegationModelsFor(t.db, t.workspaceId, 'codex')).toContainEqual({
      tier: 'heavy',
      label: '7 Nova',
      name: 'gpt-7-nova',
      id: 'gpt-7-nova',
      chosen: false,
    });
  });

  it('changes an added model in place and removes it again', async () => {
    await put({ model: 'gpt-7-nova', tier: 'top', note: '' }).expect(200);
    const changed = await put({ model: 'gpt-7-nova', tier: 'small', note: 'Cheap' }).expect(200);
    expect(codex(changed.body).addedModels).toEqual([
      { id: 'gpt-7-nova', label: '7 Nova', tier: 'small', note: 'Cheap' },
    ]);
    const removed = await put({ model: 'gpt-7-nova', tier: null }).expect(200);
    expect(codex(removed.body).addedModels).toEqual([]);
    expect(codex(removed.body).uncardedModels).toEqual([{ id: 'gpt-7-nova', label: '7 Nova' }]);
  });

  it('refuses a model the agent does not offer, one Spark already knows, and a long note', async () => {
    await put({ model: 'gpt-9', tier: 'top' }).expect(400);
    await put({ model: 'gpt-6-sol', tier: 'top' }).expect(400);
    await put({ model: 'gpt-7-nova', tier: 'huge' }).expect(400);
    await put({ model: 'gpt-7-nova', tier: 'top', note: 'x'.repeat(121) }).expect(400);
  });

  it('forgets an added model the agent stops offering without failing', async () => {
    await put({ model: 'gpt-7-nova', tier: 'top', note: '' }).expect(200);
    await saveCapabilities(t.db, t.workspaceId, {
      provider: 'codex',
      models: models.slice(0, 2),
      efforts: [{ id: 'medium', label: 'Medium', description: null }],
      defaultModel: 'gpt-6-sol',
    });
    const response = await request(app)
      .get('/api/model-cards')
      .set(LOCAL_HEADERS)
      .set('Origin', ORIGIN)
      .expect(200);
    expect(codex(response.body).addedModels).toEqual([]);
  });
});
