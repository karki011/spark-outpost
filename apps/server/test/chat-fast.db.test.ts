import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearChatAgent,
  getCapabilities,
  saveCapabilities,
} from '../src/persistence/chat-settings.ts';
import { createConversation } from '../src/persistence/conversations.ts';
import { createTestApp, ORIGIN, LOCAL_HEADERS } from './app-support.ts';
import { connectCliProvider, createTestDb, type TestDb, finishTurns } from './support.ts';

let t: TestDb;
let app: ReturnType<typeof createTestApp>;

beforeEach(async () => {
  t = await createTestDb();
  app = createTestApp(t, { fixedRunProvider: null });
});

afterEach(async () => {
  await t.cleanup();
});

const send = (method: 'get' | 'patch' | 'post', path: string, body?: object) => {
  const call = request(app)[method](path).set(LOCAL_HEADERS).set('Origin', ORIGIN);
  return body ? call.send(body) : call;
};

describe('fast mode per chat', () => {
  async function codexChat(): Promise<string> {
    await connectCliProvider(t, 'codex');
    await saveCapabilities(t.db, t.workspaceId, {
      provider: 'codex',
      models: [{ id: 'gpt-6.2-sol', label: '6.2 Sol', description: null }],
      efforts: [],
      defaultModel: 'gpt-6.2-sol',
      options: [
        {
          type: 'boolean',
          id: 'fast-mode',
          name: 'Fast mode',
          description: null,
          category: 'model_config',
          currentValue: false,
        },
      ],
      fast: [{ model: 'gpt-6.2-sol', offered: true }],
    });
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);
    await send('patch', `/api/conversations/${id}/settings`, { provider: 'codex' }).expect(200);
    return id;
  }

  const configOf = async (id: string) => {
    await finishTurns(t, id);
    const sent = await send('post', `/api/conversations/${id}/messages`, {
      id: randomUUID(),
      content: 'Hi',
    }).expect(201);
    const { rows } = await t.db.query<{ config_values: Record<string, unknown> }>(
      'SELECT config_values FROM runs WHERE id = $1',
      [sent.body.run.id],
    );
    return rows[0]!.config_values;
  };

  it('is off until the chat turns it on, and rides on the run as the agent’s own option', async () => {
    const id = await codexChat();
    const path = `/api/conversations/${id}/settings`;
    const initial = await send('get', `/api/conversations/${id}`).expect(200);
    expect(initial.body.settings.fast).toBeUndefined();
    expect(await configOf(id)).toEqual({});

    const on = await send('patch', path, { fast: true }).expect(200);
    expect(on.body.fast).toBe(true);
    expect(on.body.options).toEqual({});
    expect(await configOf(id)).toEqual({ 'fast-mode': true });

    const reread = await send('get', `/api/conversations/${id}`).expect(200);
    expect(reread.body.settings.fast).toBe(true);

    const off = await send('patch', path, { fast: false }).expect(200);
    expect(off.body.fast).toBeUndefined();
    expect(await configOf(id)).toEqual({});
    await send('patch', path, { fast: 'yes' }).expect(400);
  });

  it('reads a chat that turned the agent’s Fast mode option on before, and lists it once', async () => {
    const id = await codexChat();
    await t.db.query(`UPDATE conversations SET overrides = $2 WHERE id = $1`, [
      id,
      JSON.stringify({ codex: { options: { 'fast-mode': true } } }),
    ]);
    const chat = await send('get', `/api/conversations/${id}`).expect(200);
    expect(chat.body.settings).toMatchObject({ fast: true, options: {} });
    const capabilities = await getCapabilities(t.db, t.workspaceId, 'codex');
    expect(capabilities?.options).toEqual([]);
    expect(capabilities?.models[0]).toMatchObject({ id: 'gpt-6.2-sol', fast: true });
    const off = await send('patch', `/api/conversations/${id}/settings`, { fast: false }).expect(
      200,
    );
    expect(off.body.fast).toBeUndefined();
  });

  it('learns from a session which model offers it, without losing the model’s other facts', async () => {
    await codexChat();
    await saveCapabilities(t.db, t.workspaceId, {
      provider: 'codex',
      models: [{ id: 'gpt-6.2-sol', label: '6.2 Sol', description: null }],
      efforts: [],
      defaultModel: 'gpt-6.2-sol',
      facts: { 'gpt-6.2-sol': { efforts: ['low'], defaultEffort: 'low', fast: true } },
    });
    await saveCapabilities(t.db, t.workspaceId, {
      provider: 'codex',
      models: [{ id: 'gpt-6.2-sol', label: '6.2 Sol', description: null }],
      efforts: [],
      defaultModel: 'gpt-6.2-sol',
      fast: [
        { model: 'gpt-6.2-sol', offered: false },
        { model: 'gpt-6-luna', offered: true },
      ],
    });
    const capabilities = await getCapabilities(t.db, t.workspaceId, 'codex');
    expect(capabilities?.models[0]).toMatchObject({
      fast: false,
      efforts: ['low'],
      defaultEffort: 'low',
    });
    const stored = await t.db.query<{ model_facts: Record<string, unknown> }>(
      `SELECT model_facts FROM provider_capabilities WHERE provider = 'codex'`,
    );
    expect(stored.rows[0]!.model_facts['gpt-6-luna']).toEqual({ fast: true });
  });
});

describe('a chat that turned Fast off after using the agent’s own option', () => {
  const overridesOf = async (id: string) => {
    const { rows } = await t.db.query<{ overrides: Record<string, unknown> }>(
      'SELECT overrides FROM conversations WHERE id = $1',
      [id],
    );
    return rows[0]!.overrides;
  };

  async function legacyChat(): Promise<string> {
    await connectCliProvider(t, 'codex');
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);
    await t.db.query(`UPDATE conversations SET provider = 'codex', overrides = $2 WHERE id = $1`, [
      id,
      JSON.stringify({ codex: { options: { 'fast-mode': true, personality: 'dry' } } }),
    ]);
    return id;
  }

  it('stays off when the chat’s agent is cleared, and keeps its other options', async () => {
    const id = await legacyChat();
    const path = `/api/conversations/${id}/settings`;
    const off = await send('patch', path, { fast: false }).expect(200);
    expect(off.body.fast).toBeUndefined();
    expect(await overridesOf(id)).toEqual({
      codex: { fast: false, options: { personality: 'dry' } },
    });

    await clearChatAgent(t.db, id);
    expect(await overridesOf(id)).toEqual({ codex: { options: { personality: 'dry' } } });
    const after = await send('patch', path, { provider: 'codex' }).expect(200);
    expect(after.body.fast).toBeUndefined();
    expect(after.body.options).toEqual({ personality: 'dry' });
  });

  it('drops the old option when Fast is turned on, and when the agent is cleared untouched', async () => {
    const on = await legacyChat();
    await send('patch', `/api/conversations/${on}/settings`, { fast: true }).expect(200);
    expect(await overridesOf(on)).toEqual({
      codex: { fast: true, options: { personality: 'dry' } },
    });

    const untouched = randomUUID();
    await createConversation(t.db, t.workspaceId, untouched);
    await t.db.query(`UPDATE conversations SET provider = 'codex', overrides = $2 WHERE id = $1`, [
      untouched,
      JSON.stringify({ codex: { model: 'gpt-6-sol', options: { 'fast-mode': true } } }),
    ]);
    await clearChatAgent(t.db, untouched);
    expect(await overridesOf(untouched)).toEqual({});
  });
});
