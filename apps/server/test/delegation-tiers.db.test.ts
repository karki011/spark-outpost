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
  { id: 'gpt-6-astra', label: '6 Astra', description: 'Frontier' },
  { id: 'gpt-6-sol', label: '6 Sol', description: 'Workhorse' },
  { id: 'gpt-6-luna', label: '6 Luna', description: 'Fast' },
];

const send = (method: 'get' | 'put', path: string, body?: object) => {
  const call = request(app)[method](path).set(LOCAL_HEADERS).set('Origin', ORIGIN);
  return body ? call.send(body) : call;
};

function codexSlots(response: ModelCardsResponse) {
  const codex = response.providers.find((entry) => entry.provider.provider === 'codex');
  return Object.fromEntries(
    (codex?.delegation.slots ?? []).map((slot) => [slot.tier, slot.model?.id ?? null]),
  );
}

beforeEach(async () => {
  t = await createTestDb();
  app = createTestApp(t, { fixedRunProvider: null });
  await connectCliProvider(t, 'codex');
  await saveCapabilities(t.db, t.workspaceId, {
    provider: 'codex',
    models,
    efforts: [{ id: 'medium', label: 'Medium', description: null }],
    defaultModel: 'gpt-6-astra',
  });
});

afterEach(async () => {
  await t.cleanup();
});

describe('delegation tiers', () => {
  it('starts from Spark’s suggestion for each slot', async () => {
    const response = await send('get', '/api/model-cards').expect(200);
    expect(codexSlots(response.body)).toEqual({
      light: 'gpt-6-luna',
      medium: 'gpt-6-sol',
      heavy: null,
    });
  });

  it('keeps the user’s choice and tells the chat’s agent about it', async () => {
    const saved = await send('put', '/api/delegation-tiers/codex', {
      tier: 'heavy',
      model: 'gpt-6-astra',
    }).expect(200);
    expect(codexSlots(saved.body).heavy).toBe('gpt-6-astra');

    const again = await send('get', '/api/model-cards').expect(200);
    expect(codexSlots(again.body).heavy).toBe('gpt-6-astra');
    expect(await delegationModelsFor(t.db, t.workspaceId, 'codex')).toContainEqual({
      tier: 'heavy',
      label: 'GPT-6 Astra',
      name: 'gpt-6-astra',
      id: 'gpt-6-astra',
      chosen: true,
    });
  });

  it('saves the same slot twice without a duplicate', async () => {
    const body = { tier: 'light', model: 'gpt-6-sol' };
    await send('put', '/api/delegation-tiers/codex', body).expect(200);
    await send('put', '/api/delegation-tiers/codex', { ...body, model: 'gpt-6-astra' }).expect(200);
    const { rows } = await t.db.query(
      `SELECT model FROM delegation_tiers WHERE workspace_id = $1 AND tier = 'light'`,
      [t.workspaceId],
    );
    expect(rows).toEqual([{ model: 'gpt-6-astra' }]);
  });

  it('goes back to the suggestion when the choice is cleared', async () => {
    await send('put', '/api/delegation-tiers/codex', { tier: 'light', model: 'gpt-6-sol' });
    const reset = await send('put', '/api/delegation-tiers/codex', {
      tier: 'light',
      model: null,
    }).expect(200);
    expect(codexSlots(reset.body).light).toBe('gpt-6-luna');
  });

  it('refuses a model the agent does not offer, an unknown slot and an unknown provider', async () => {
    await send('put', '/api/delegation-tiers/codex', { tier: 'light', model: 'gpt-9' }).expect(400);
    await send('put', '/api/delegation-tiers/codex', { tier: 'huge', model: null }).expect(400);
    await send('put', '/api/delegation-tiers/nope', { tier: 'light', model: null }).expect(400);
  });

  it('names no models for a provider with nothing saved', async () => {
    expect(await delegationModelsFor(t.db, t.workspaceId, 'claude')).toEqual([]);
  });
});
