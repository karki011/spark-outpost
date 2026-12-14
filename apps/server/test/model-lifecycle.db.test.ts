import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ModelFactsMap } from '@spark-outpost/contracts';
import { markModelRejected } from '../src/model-access/store.ts';
import { refreshStaleModelLists } from '../src/model-cards/refresh-sweep.ts';
import {
  addedModels,
  dropCardedAddedModels,
  saveAddedModel,
} from '../src/persistence/added-models.ts';
import { getCapabilities, saveCapabilities } from '../src/persistence/chat-settings.ts';
import { getConversationDetail, sendUserMessage } from '../src/persistence/conversations.ts';
import { loadModelFacts } from '../src/persistence/model-facts.ts';
import { createTestApp, LOCAL_HEADERS, ORIGIN } from './app-support.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
const DAY_MS = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

const models = [
  { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', description: null },
  { id: 'gpt-6-luna', label: 'GPT-6 Luna', description: null },
];
const efforts = ['low', 'medium', 'high', 'ultra'].map((id) => ({
  id,
  label: id,
  description: null,
}));

function facts(): ModelFactsMap {
  return {
    'gpt-6.2-sol': { efforts: ['low', 'high'], defaultEffort: 'low' },
    'gpt-5.6-luna': {
      efforts: ['low', 'medium'],
      defaultEffort: 'low',
      retiresOn: inDays(10),
      successor: 'gpt-6.2-sol',
    },
  };
}

async function saveCodex(withFacts: ModelFactsMap | undefined) {
  await saveCapabilities(t.db, t.workspaceId, {
    provider: 'codex',
    models,
    efforts,
    defaultModel: 'gpt-6.2-sol',
    facts: withFacts,
  });
}

beforeEach(async () => {
  t = await createTestDb();
  await connectCliProvider(t, 'codex');
});

afterEach(async () => {
  await t.cleanup();
});

describe('model facts the agent reports', () => {
  it('never suggests a model the agent reports retired in place of one the sign-in cannot use', async () => {
    await saveCapabilities(t.db, t.workspaceId, {
      provider: 'codex',
      models: [
        { id: 'gpt-6.1-sol', label: 'GPT-6.1 Sol', description: null },
        { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', description: null },
        { id: 'gpt-6-luna', label: 'GPT-6 Luna', description: null },
      ],
      efforts,
      defaultModel: 'gpt-6-luna',
      facts: { 'gpt-6.2-sol': { retiresOn: inDays(-1) } },
    });
    await markModelRejected(t.db, t.workspaceId, 'codex', {
      id: 'gpt-6.1-sol',
      label: 'GPT-6.1 Sol',
    });
    const caps = await getCapabilities(t.db, t.workspaceId, 'codex');
    const rejected = caps?.models.find((model) => model.id === 'gpt-6.1-sol');
    expect(rejected?.availability).toBe('unusable');
    expect(rejected?.switchTo?.id).toBe('gpt-6-luna');
  });

  it('never starts a chat on a model the agent reports retired', async () => {
    await saveCapabilities(t.db, t.workspaceId, {
      provider: 'codex',
      models: [
        { id: 'gpt-6-sol', label: 'GPT-6 Sol', description: null },
        { id: 'gpt-6-luna', label: 'GPT-6 Luna', description: null },
      ],
      efforts,
      defaultModel: 'gpt-6-sol',
      facts: { 'gpt-6-sol': { retiresOn: inDays(-1) } },
    });
    await t.db.query(
      `UPDATE provider_connections SET model = 'gpt-6-sol' WHERE workspace_id = $1`,
      [t.workspaceId],
    );
    await markModelRejected(t.db, t.workspaceId, 'codex', { id: 'gpt-6-sol', label: 'GPT-6 Sol' });
    const capabilities = await getCapabilities(t.db, t.workspaceId, 'codex');
    expect(capabilities?.defaultModel).toBe('gpt-6-luna');
    expect(capabilities?.access?.defaultIssue).toBeNull();
  });

  it('keeps the facts when a turn saves a list without them', async () => {
    await saveCodex(facts());
    await saveCodex(undefined);
    expect(await loadModelFacts(t.db, t.workspaceId, 'codex')).toEqual(facts());
  });

  it('puts the agent’s levels and default ahead of the card, and the card ahead of nothing', async () => {
    await saveCodex(facts());
    const capabilities = await getCapabilities(t.db, t.workspaceId, 'codex');
    const sol = capabilities?.models.find((model) => model.id === 'gpt-6.2-sol');
    const luna = capabilities?.models.find((model) => model.id === 'gpt-6-luna');
    expect(sol).toMatchObject({ efforts: ['low', 'high'], defaultEffort: 'low' });
    expect(luna).toMatchObject({
      efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
      defaultEffort: 'medium',
    });
  });

  it('ignores stored facts that are not valid', async () => {
    await saveCodex(undefined);
    await t.db.query(
      `UPDATE provider_capabilities SET model_facts = '{"gpt-6.2-sol": {"efforts": "all"}}'`,
    );
    expect(await loadModelFacts(t.db, t.workspaceId, 'codex')).toEqual({});
  });

  it('reads facts once a day in the sweep while the list itself is fresh', async () => {
    await saveCodex(undefined);
    const readAt = new Map();
    let reads = 0;
    const reader = {
      readAt,
      read: async () => {
        reads += 1;
        return facts();
      },
    };
    const probe = () => Promise.reject(new Error('the list is fresh'));
    await refreshStaleModelLists(t.db, t.workspaceId, probe, new Date(), reader);
    await refreshStaleModelLists(t.db, t.workspaceId, probe, new Date(), reader);
    expect(reads).toBe(1);
    expect(await loadModelFacts(t.db, t.workspaceId, 'codex')).toEqual(facts());
  });
});

describe('added models that now have a card', () => {
  it('drops an added model once a card matches it, by id or by the label it is offered under', async () => {
    await saveCapabilities(t.db, t.workspaceId, {
      provider: 'codex',
      models: [...models, { id: 'gpt-7-nova', label: '7 Nova', description: null }],
      efforts,
      defaultModel: 'gpt-6.2-sol',
    });
    await saveAddedModel(t.db, t.workspaceId, 'codex', 'gpt-6-luna', { tier: 'small', note: '' });
    await saveAddedModel(t.db, t.workspaceId, 'codex', 'gpt-7-nova', { tier: 'top', note: '' });
    expect(await dropCardedAddedModels(t.db, t.workspaceId)).toBe(1);
    expect([...((await addedModels(t.db, t.workspaceId)).get('codex')?.keys() ?? [])]).toEqual([
      'gpt-7-nova',
    ]);
  });

  it('keeps an added model the agent no longer offers', async () => {
    const offer = (list: typeof models) =>
      saveCapabilities(t.db, t.workspaceId, {
        provider: 'codex',
        models: list,
        efforts,
        defaultModel: 'gpt-6.2-sol',
      });
    await offer([
      ...models.slice(0, 1),
      { id: 'gpt-6-luna', label: 'Luna Preview', description: null },
    ]);
    await saveAddedModel(t.db, t.workspaceId, 'codex', 'gpt-6-luna', { tier: 'small', note: '' });
    await offer(models.slice(0, 1));
    expect(await dropCardedAddedModels(t.db, t.workspaceId)).toBe(0);
    expect((await addedModels(t.db, t.workspaceId)).get('codex')?.has('gpt-6-luna')).toBe(true);
  });
});

describe('saved picks of a retiring model', () => {
  let app: ReturnType<typeof createTestApp>;
  const teammateId = randomUUID();

  const send = (path: string, body?: object) =>
    (body ? request(app).post(path).send(body) : request(app).get(path))
      .set(LOCAL_HEADERS)
      .set('Origin', ORIGIN);

  async function picks() {
    const { rows } = await t.db.query<{ source: string; model: string | null }>(
      `SELECT 'connection' AS source, model FROM provider_connections WHERE workspace_id = $1
       UNION ALL SELECT 'tier', model FROM delegation_tiers WHERE workspace_id = $1
       UNION ALL SELECT 'spark', model FROM teammates WHERE workspace_id = $1
       UNION ALL SELECT 'meeting', meeting_model FROM profiles WHERE workspace_id = $1
       UNION ALL SELECT 'assistant', assistant_model FROM profiles WHERE workspace_id = $1
       ORDER BY 1`,
      [t.workspaceId],
    );
    return Object.fromEntries(rows.map((row) => [row.source, row.model]));
  }

  beforeEach(async () => {
    app = createTestApp(t, { fixedRunProvider: null });
    await saveCodex(facts());
    const id = t.workspaceId;
    await t.db.query(
      `UPDATE provider_connections SET model = 'gpt-5.6-luna' WHERE workspace_id = $1`,
      [id],
    );
    await t.db.query(
      `INSERT INTO delegation_tiers (workspace_id, provider, tier, model)
       VALUES ($1, 'codex', 'heavy', 'gpt-5.6-luna')`,
      [id],
    );
    await t.db.query(
      `INSERT INTO teammates (id, workspace_id, name, face_shape, face_color, provider, model)
       VALUES ($2, $1, 'Reviewer', 'round', 'ember', 'codex', 'gpt-5.6-luna')`,
      [id, teammateId],
    );
    await t.db.query(
      `INSERT INTO profiles (workspace_id, meeting_provider, meeting_model, assistant_provider,
         assistant_model_choice, assistant_model)
       VALUES ($1, 'codex', 'gpt-5.6-luna', 'codex', 'pick', 'gpt-5.6-luna')`,
      [id],
    );
  });

  it('counts every saved pick and names the successor the agent reports', async () => {
    const response = await send('/api/model-cards').expect(200);
    expect(response.body.retiringPicks).toEqual([
      {
        provider: 'codex',
        model: 'gpt-5.6-luna',
        label: 'GPT-5.6 Luna',
        state: 'retiring',
        on: inDays(10),
        count: 5,
        successor: { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol' },
      },
    ]);
  });

  it('moves every pick in one request, and a repeat changes nothing', async () => {
    const body = { from: 'gpt-5.6-luna', to: 'gpt-6.2-sol' };
    const first = await send('/api/model-cards/codex/switch-picks', body).expect(200);
    expect(first.body.retiringPicks).toEqual([]);
    const moved = {
      assistant: 'gpt-6.2-sol',
      connection: 'gpt-6.2-sol',
      meeting: 'gpt-6.2-sol',
      spark: 'gpt-6.2-sol',
      tier: 'gpt-6.2-sol',
    };
    expect(await picks()).toEqual(moved);
    await send('/api/model-cards/codex/switch-picks', body).expect(200);
    expect(await picks()).toEqual(moved);
    const { rows } = await t.db.query<{ detail: Record<string, unknown> }>(
      `SELECT detail FROM remote_audit WHERE workspace_id = $1 AND action = 'models_switched'
       ORDER BY created_at`,
      [t.workspaceId],
    );
    expect(rows.map((row) => row.detail)).toEqual([
      expect.objectContaining({
        from: 'gpt-5.6-luna',
        to: 'gpt-6.2-sol',
        connections: 1,
        sparks: 1,
      }),
      expect.objectContaining({ connections: 0, tiers: 0, sparks: 0, meetings: 0, assistant: 0 }),
    ]);
  });

  async function idleLinkedChat() {
    const conversationId = randomUUID();
    await request(app)
      .put(`/api/conversations/${conversationId}/teammate`)
      .send({ teammateId })
      .set(LOCAL_HEADERS)
      .set('Origin', ORIGIN)
      .expect(200);
    const sent = await sendUserMessage(
      t.db,
      conversationId,
      { id: randomUUID(), content: 'Review my branch' },
      { provider: 'codex' },
    );
    await t.db.query(`UPDATE runs SET status = 'succeeded' WHERE id = $1`, [sent.run.id]);
    await t.db.query(
      `INSERT INTO provider_sessions
         (id, conversation_id, provider, agent_key, session_id, cwd, settings_hash)
       VALUES ($1, $2, 'codex', 'chat:chat', $3, '/work', 'h')`,
      [randomUUID(), conversationId, randomUUID()],
    );
    return conversationId;
  }

  async function chatState(conversationId: string) {
    const detail = await getConversationDetail(t.db, conversationId);
    const { rows } = await t.db.query<{ open: boolean }>(
      'SELECT closed_at IS NULL AS open FROM provider_sessions WHERE conversation_id = $1',
      [conversationId],
    );
    return {
      model: detail?.settings.model,
      sessionOpen: rows[0]!.open,
      notes: (detail?.topics ?? []).filter((topic) => topic.kind === 'spark_settings').length,
    };
  }

  it('saves nothing when part of the switch fails, so a retry finishes it all', async () => {
    const body = { from: 'gpt-5.6-luna', to: 'gpt-6.2-sol' };
    const chat = await idleLinkedChat();
    const before = { picks: await picks(), chat: await chatState(chat) };
    expect(before.chat).toMatchObject({ sessionOpen: true, notes: 0 });
    await t.db.query(`CREATE FUNCTION refuse_audit() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'audit down'; END $$`);
    await t.db.query(`CREATE TRIGGER refuse_audit BEFORE INSERT ON remote_audit
      FOR EACH ROW EXECUTE FUNCTION refuse_audit()`);
    await send('/api/model-cards/codex/switch-picks', body).expect(500);
    expect({ picks: await picks(), chat: await chatState(chat) }).toEqual(before);
    await t.db.query('DROP TRIGGER refuse_audit ON remote_audit');
    await send('/api/model-cards/codex/switch-picks', body).expect(200);
    expect(await picks()).toMatchObject({ connection: 'gpt-6.2-sol', spark: 'gpt-6.2-sol' });
    expect(await chatState(chat)).toEqual({ model: 'gpt-6.2-sol', sessionOpen: false, notes: 1 });
  });

  it('leaves a pick that changed meanwhile alone', async () => {
    await t.db.query(`UPDATE profiles SET meeting_model = 'gpt-6-luna' WHERE workspace_id = $1`, [
      t.workspaceId,
    ]);
    await send('/api/model-cards/codex/switch-picks', {
      from: 'gpt-5.6-luna',
      to: 'gpt-6.2-sol',
    }).expect(200);
    expect((await picks()).meeting).toBe('gpt-6-luna');
    expect((await picks()).connection).toBe('gpt-6.2-sol');
  });

  it('names a successor delegated work can use, and refuses one it cannot', async () => {
    await saveCapabilities(t.db, t.workspaceId, {
      provider: 'codex',
      models: [{ id: 'default', label: 'Default', description: null }, ...models],
      efforts,
      defaultModel: 'gpt-6.2-sol',
      facts: { ...facts(), 'gpt-5.6-luna': { retiresOn: inDays(10), successor: 'default' } },
    });
    const response = await send('/api/model-cards').expect(200);
    expect(response.body.retiringPicks[0].successor.id).not.toBe('default');
    await send('/api/model-cards/codex/switch-picks', {
      from: 'gpt-5.6-luna',
      to: 'default',
    }).expect(400);
    expect(await picks()).toMatchObject({ connection: 'gpt-5.6-luna', tier: 'gpt-5.6-luna' });
    await t.db.query(`DELETE FROM delegation_tiers WHERE workspace_id = $1`, [t.workspaceId]);
    const others = await send('/api/model-cards').expect(200);
    expect(others.body.retiringPicks[0].successor.id).toBe('default');
  });

  it('refuses a successor the agent does not offer or that is retiring itself', async () => {
    await send('/api/model-cards/codex/switch-picks', {
      from: 'gpt-5.6-luna',
      to: 'gpt-9',
    }).expect(400);
    await send('/api/model-cards/codex/switch-picks', {
      from: 'gpt-6-luna',
      to: 'gpt-5.6-luna',
    }).expect(400);
    expect((await picks()).connection).toBe('gpt-5.6-luna');
  });
});
