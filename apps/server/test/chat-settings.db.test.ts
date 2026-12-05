import { randomUUID } from 'node:crypto';
import { ProviderError } from '../src/providers/provider.ts';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getCapabilities, saveCapabilities } from '../src/persistence/chat-settings.ts';
import { createConversation } from '../src/persistence/conversations.ts';
import { FAKE_CLAUDE_MODES } from '../src/providers/fake.ts';
import { createProject } from '../src/projects/projects.ts';
import { updateProfile } from '../src/persistence/setup.ts';
import { createTestApp, ORIGIN, LOCAL_HEADERS } from './app-support.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let root: string;
let probes = 0;
let probeFailure: string | null = null;
let app: ReturnType<typeof createTestApp>;

beforeEach(async () => {
  t = await createTestDb();
  root = await realpath(await mkdtemp(join(tmpdir(), 'spark-chat-settings-')));
  probes = 0;
  probeFailure = null;
  app = createTestApp(t, {
    fixedRunProvider: null,
    probeCapabilities: async (provider) => {
      probes += 1;
      if (probeFailure) throw new ProviderError(probeFailure);
      return {
        provider,
        models: [{ id: 'fast', label: 'Fast', description: 'Quick answers' }],
        efforts: [{ id: 'low', label: 'Low', description: null }],
        defaultModel: 'fast',
        modes: FAKE_CLAUDE_MODES,
        defaultMode: 'default',
        options: [
          {
            type: 'boolean' as const,
            id: 'fast',
            name: 'Fast mode',
            description: null,
            category: 'model_config',
            currentValue: false,
          },
        ],
      };
    },
  });
});

afterEach(async () => {
  await t.cleanup();
  await rm(root, { recursive: true, force: true });
});

const send = (method: 'get' | 'patch' | 'post', path: string, body?: object) => {
  const call = request(app)[method](path).set(LOCAL_HEADERS).set('Origin', ORIGIN);
  return body ? call.send(body) : call;
};

describe('chat settings', () => {
  it('start from the default provider and override per chat without touching defaults', async () => {
    await connectCliProvider(t, 'claude');
    await connectCliProvider(t, 'codex');
    await updateProfile(t.db, t.workspaceId, { defaultProvider: 'claude' });
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);

    const initial = await send('get', `/api/conversations/${id}`).expect(200);
    expect(initial.body.settings).toEqual({
      provider: 'claude',
      model: null,
      effort: 'medium',
      permission: 'do',
      agentMode: 'auto',
      level: 'full-auto',
      options: {},
    });

    const switched = await send('patch', `/api/conversations/${id}/settings`, {
      provider: 'codex',
      model: 'gpt-6-sol',
    }).expect(200);
    expect(switched.body).toEqual({
      provider: 'codex',
      model: 'gpt-6-sol',
      effort: 'medium',
      permission: 'do',
      agentMode: 'agent',
      level: 'full-auto',
      options: {},
    });

    const effort = await send('patch', `/api/conversations/${id}/settings`, {
      effort: 'high',
    }).expect(200);
    expect(effort.body).toMatchObject({ provider: 'codex', model: 'gpt-6-sol', effort: 'high' });

    const message = await send('post', `/api/conversations/${id}/messages`, {
      id: randomUUID(),
      content: 'Hi',
    }).expect(201);
    expect(message.body.run).toMatchObject({
      provider: 'codex',
      model: 'gpt-6-sol',
      effort: 'high',
    });

    const other = randomUUID();
    await createConversation(t.db, t.workspaceId, other);
    const fresh = await send('get', `/api/conversations/${other}`).expect(200);
    expect(fresh.body.settings.provider).toBe('claude');
  });

  it('sends the default model when the chat has none, and a pin Claude no longer lists as typed', async () => {
    await connectCliProvider(t, 'claude');
    await send('get', '/api/providers/claude/capabilities').expect(200);
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);
    const message = await send('post', `/api/conversations/${id}/messages`, {
      id: randomUUID(),
      content: 'Hi',
    }).expect(201);
    expect(message.body.run).toMatchObject({ provider: 'claude', model: 'fast' });

    await send('patch', `/api/conversations/${id}/settings`, { model: 'retired' }).expect(200);
    const retired = await send('post', `/api/conversations/${id}/messages`, {
      id: randomUUID(),
      content: 'Again',
    }).expect(201);
    expect(retired.body.run).toMatchObject({ model: 'retired', modelSwitch: null });
  });

  it('lets a CLI provider pick a default model from its capability snapshot', async () => {
    await connectCliProvider(t, 'claude');
    await send('patch', '/api/providers/claude/defaults', { model: 'fast' }).expect(400);
    await send('get', '/api/providers/claude/capabilities').expect(200);
    await send('patch', '/api/providers/claude/defaults', { model: 'fast' }).expect(200);
    await send('patch', '/api/providers/claude/defaults', { model: 'nope' }).expect(400);
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);
    const detail = await send('get', `/api/conversations/${id}`).expect(200);
    expect(detail.body.settings).toMatchObject({ provider: 'claude', model: 'fast' });
  });

  it('remembers each provider’s choices when the chat switches back and forth', async () => {
    await connectCliProvider(t, 'claude');
    await connectCliProvider(t, 'codex');
    await updateProfile(t.db, t.workspaceId, { defaultLevel: 'hands-off' });
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);
    const path = `/api/conversations/${id}/settings`;
    await send('patch', path, {
      model: 'sonnet',
      effort: 'max',
      agentMode: 'acceptEdits',
      level: 'full-auto',
    }).expect(200);
    await send('patch', path, { provider: 'codex' }).expect(200);
    const codex = await send('patch', path, { model: 'gpt-6-sol', effort: 'high' }).expect(200);
    expect(codex.body).toEqual({
      provider: 'codex',
      model: 'gpt-6-sol',
      effort: 'high',
      permission: 'do',
      agentMode: 'agent',
      level: 'hands-off',
      options: {},
    });
    const codexAsk = await send('patch', path, { agentMode: 'read-only' }).expect(200);
    expect(codexAsk.body).toMatchObject({
      provider: 'codex',
      agentMode: 'read-only',
      permission: 'ask',
    });
    const back = await send('patch', path, { provider: 'claude' }).expect(200);
    expect(back.body).toEqual({
      provider: 'claude',
      model: 'sonnet',
      effort: 'max',
      permission: 'do',
      agentMode: 'acceptEdits',
      level: 'full-auto',
      options: {},
    });
    const again = await send('patch', path, { provider: 'codex' }).expect(200);
    expect(again.body).toMatchObject({ model: 'gpt-6-sol', effort: 'high' });
    const reset = await send('patch', path, { model: null }).expect(200);
    expect(reset.body.model).toBeNull();
  });

  it('takes only modes and options the provider offers, and keeps the agent session when they change', async () => {
    await connectCliProvider(t, 'claude');
    await send('get', '/api/providers/claude/capabilities').expect(200);
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);
    const path = `/api/conversations/${id}/settings`;
    const bad = await send('patch', path, { agentMode: 'yolo' }).expect(400);
    expect(bad.body.error).toBe("Claude doesn't offer that mode.");
    await send('patch', path, { agentMode: 'bypassPermissions' }).expect(200);
    await send('patch', path, { options: { fast: 'maybe' } }).expect(400);
    const fast = await send('patch', path, { options: { fast: true } }).expect(200);
    expect(fast.body).toMatchObject({ fast: true, options: {} });
    const planned = await send('patch', path, { agentMode: 'plan' }).expect(200);
    expect(planned.body).toMatchObject({ agentMode: 'plan', permission: 'ask' });
  });

  it('switches a running Do turn to the mode you pick, and a queued one before it starts', async () => {
    await connectCliProvider(t, 'claude');
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);
    const { project } = await createProject(t.db, t.workspaceId, root);
    await send('patch', `/api/conversations/${id}/settings`, { projectIds: [project.id] }).expect(
      200,
    );
    const first = await send('post', `/api/conversations/${id}/messages`, {
      id: randomUUID(),
      content: 'Build it',
    }).expect(201);
    await t.db.query(`UPDATE runs SET status = 'running' WHERE id = $1`, [first.body.run.id]);
    const second = await send('post', `/api/conversations/${id}/messages`, {
      id: randomUUID(),
      content: 'And this',
    }).expect(201);
    await send('patch', `/api/conversations/${id}/settings`, { agentMode: 'acceptEdits' }).expect(
      200,
    );
    const { rows } = await t.db.query<{
      id: string;
      agent_mode: string;
      requested_mode: string | null;
    }>('SELECT id, agent_mode, requested_mode FROM runs WHERE conversation_id = $1', [id]);
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect(byId.get(first.body.run.id)).toMatchObject({
      agent_mode: 'auto',
      requested_mode: 'acceptEdits',
    });
    expect(byId.get(second.body.run.id)).toMatchObject({
      agent_mode: 'acceptEdits',
      requested_mode: null,
    });
    const sessions = await t.db.query(
      'SELECT 1 FROM provider_sessions WHERE closed_at IS NOT NULL',
    );
    expect(sessions.rows).toEqual([]);
  });

  it('refuses a provider that is not connected', async () => {
    await connectCliProvider(t, 'claude');
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);
    const refused = await send('patch', `/api/conversations/${id}/settings`, {
      provider: 'codex',
    }).expect(400);
    expect(refused.body.error).toBe('Connect this provider before using it in a chat.');
  });
});

describe('provider capabilities', () => {
  it('probes once, then serves the cached snapshot until a refresh is asked for', async () => {
    await connectCliProvider(t, 'claude');
    const first = await send('get', '/api/providers/claude/capabilities').expect(200);
    expect(first.body).toMatchObject({ provider: 'claude', defaultModel: 'fast' });
    await send('get', '/api/providers/claude/capabilities').expect(200);
    expect(probes).toBe(1);
    await send('get', '/api/providers/claude/capabilities?refresh=1').expect(200);
    expect(probes).toBe(2);
    await send('get', '/api/providers/codex/capabilities').expect(400);
  });

  it('probes once more for a snapshot saved before modes were reported', async () => {
    await connectCliProvider(t, 'claude');
    await t.db.query(
      `INSERT INTO provider_capabilities (workspace_id, provider, models, efforts, default_model)
       VALUES ($1, 'claude', '[]', '[]', NULL)`,
      [t.workspaceId],
    );
    const first = await send('get', '/api/providers/claude/capabilities').expect(200);
    expect(first.body.modes.map((mode: { id: string }) => mode.id)).toContain('acceptEdits');
    await send('get', '/api/providers/claude/capabilities').expect(200);
    expect(probes).toBe(1);
  });

  it('says why the probe failed when nothing is cached', async () => {
    await connectCliProvider(t, 'claude');
    probeFailure = 'Claude Code took too long to report its models.';
    const failed = await send('get', '/api/providers/claude/capabilities').expect(502);
    expect(failed.body).toEqual({ error: probeFailure });
    probeFailure = null;
    await send('get', '/api/providers/claude/capabilities?refresh=1').expect(200);
  });
});

describe('the effort a chat runs at', () => {
  const option = (id: string, label: string) => ({ id, label, description: null });

  async function codexChat(): Promise<string> {
    await connectCliProvider(t, 'codex');
    await saveCapabilities(t.db, t.workspaceId, {
      provider: 'codex',
      models: [option('gpt-6.1-sol', '6.1 Sol'), option('gpt-6-luna', '6 Luna')],
      efforts: ['low', 'medium', 'high', 'ultra'].map((id) => option(id, id)),
      defaultModel: 'gpt-6.1-sol',
      facts: {
        'gpt-6.1-sol': { efforts: ['low', 'medium', 'high', 'ultra'], defaultEffort: 'low' },
        'gpt-6-luna': { efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' },
      },
    });
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);
    return id;
  }

  const runOf = async (id: string) => {
    const sent = await send('post', `/api/conversations/${id}/messages`, {
      id: randomUUID(),
      content: 'Hi',
    }).expect(201);
    return sent.body.run as { model: string; effort: string };
  };

  it('is the model’s own default while setup’s medium is the saved provider effort', async () => {
    const id = await codexChat();
    const path = `/api/conversations/${id}/settings`;
    const sol = await send('patch', path, { provider: 'codex', model: 'gpt-6.1-sol' }).expect(200);
    expect(sol.body).toMatchObject({ model: 'gpt-6.1-sol', effort: 'low', savedEffort: 'medium' });
    expect(await runOf(id)).toMatchObject({ model: 'gpt-6.1-sol', effort: 'low' });

    const luna = await send('patch', path, { model: 'gpt-6-luna' }).expect(200);
    expect(luna.body.effort).toBe('medium');
    expect(luna.body.savedEffort).toBeUndefined();
  });

  it('is the level the user saved for the provider, on every model that offers it', async () => {
    const id = await codexChat();
    const path = `/api/conversations/${id}/settings`;
    await send('patch', '/api/providers/codex/defaults', { effort: 'ultra' }).expect(200);
    const sol = await send('patch', path, { provider: 'codex', model: 'gpt-6.1-sol' }).expect(200);
    expect(sol.body.effort).toBe('ultra');
    const luna = await send('patch', path, { model: 'gpt-6-luna' }).expect(200);
    expect(luna.body).toMatchObject({ effort: 'medium', savedEffort: 'ultra' });
    expect(await runOf(id)).toMatchObject({ model: 'gpt-6-luna', effort: 'medium' });
  });

  it('is the chat’s own choice, and the new model’s default after a switch that drops it', async () => {
    const id = await codexChat();
    const path = `/api/conversations/${id}/settings`;
    const chosen = await send('patch', path, {
      provider: 'codex',
      model: 'gpt-6.1-sol',
      effort: 'ultra',
    }).expect(200);
    expect(chosen.body.effort).toBe('ultra');
    const switched = await send('patch', path, { model: 'gpt-6-luna' }).expect(200);
    expect(switched.body).toMatchObject({ effort: 'medium', savedEffort: 'ultra' });
    expect(await runOf(id)).toMatchObject({ effort: 'medium' });
    const back = await send('patch', path, { model: 'gpt-6.1-sol' }).expect(200);
    expect(back.body.effort).toBe('ultra');
  });
});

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
      fast: { model: 'gpt-6.2-sol', offered: true },
    });
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);
    await send('patch', `/api/conversations/${id}/settings`, { provider: 'codex' }).expect(200);
    return id;
  }

  const configOf = async (id: string) => {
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
      fast: { model: 'gpt-6.2-sol', offered: false },
    });
    const capabilities = await getCapabilities(t.db, t.workspaceId, 'codex');
    expect(capabilities?.models[0]).toMatchObject({
      fast: false,
      efforts: ['low'],
      defaultEffort: 'low',
    });
  });
});
