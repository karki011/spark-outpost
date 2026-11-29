import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProviderId } from '@spark-outpost/contracts';
import { refreshStaleModelLists } from '../src/model-cards/refresh-sweep.ts';
import { getCapabilities, saveCapabilities } from '../src/persistence/chat-settings.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
const DAY_MS = 24 * 60 * 60 * 1000;
const efforts = [{ id: 'medium', label: 'Medium', description: null }];

function snapshot(provider: ProviderId, model: string) {
  return {
    provider,
    models: [{ id: model, label: model, description: null }],
    efforts,
    defaultModel: model,
  };
}

function probing(fails: ProviderId[] = []) {
  const asked: ProviderId[] = [];
  const probe = async (provider: ProviderId) => {
    asked.push(provider);
    if (fails.includes(provider)) throw new Error('agent did not start');
    return snapshot(provider, 'new-model');
  };
  return { asked, probe };
}

async function modelsOf(provider: ProviderId) {
  return (await getCapabilities(t.db, t.workspaceId, provider))?.models.map((model) => model.id);
}

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

describe('the daily model list check', () => {
  it('asks a connected agent whose list was never saved or is over a day old', async () => {
    await connectCliProvider(t, 'codex');
    await connectCliProvider(t, 'claude');
    await saveCapabilities(t.db, t.workspaceId, snapshot('claude', 'old-model'));
    const { asked, probe } = probing();
    const later = new Date(Date.now() + DAY_MS + 60_000);
    expect((await refreshStaleModelLists(t.db, t.workspaceId, probe, later)).sort()).toEqual([
      'claude',
      'codex',
    ]);
    expect(asked.sort()).toEqual(['claude', 'codex']);
    expect(await modelsOf('claude')).toEqual(['new-model']);
  });

  it('leaves a list saved in the last day and an agent that is not connected alone', async () => {
    await connectCliProvider(t, 'claude');
    await saveCapabilities(t.db, t.workspaceId, snapshot('claude', 'old-model'));
    const { asked, probe } = probing();
    expect(await refreshStaleModelLists(t.db, t.workspaceId, probe, new Date())).toEqual([]);
    expect(asked).toEqual([]);
    expect(await modelsOf('claude')).toEqual(['old-model']);
  });

  it('keeps the old list when the agent cannot be asked, and still asks the others', async () => {
    await connectCliProvider(t, 'codex');
    await connectCliProvider(t, 'claude');
    await saveCapabilities(t.db, t.workspaceId, snapshot('claude', 'old-model'));
    const { probe } = probing(['claude']);
    const later = new Date(Date.now() + DAY_MS + 60_000);
    expect(await refreshStaleModelLists(t.db, t.workspaceId, probe, later)).toEqual(['codex']);
    expect(await modelsOf('claude')).toEqual(['old-model']);
    expect(await modelsOf('codex')).toEqual(['new-model']);
  });
});
