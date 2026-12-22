import { randomUUID } from 'node:crypto';
import type { CapabilityOption } from '@spark-outpost/contracts';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveRunTarget } from '../src/api/run-target.ts';
import { loadAccess, recordAccount } from '../src/model-access/store.ts';
import { getCapabilities, saveCapabilities } from '../src/persistence/chat-settings.ts';
import { createConversation } from '../src/persistence/conversations.ts';
import { updateProviderDefaults } from '../src/persistence/provider-defaults.ts';
import { saveConnection } from '../src/persistence/setup.ts';
import {
  ModelRejectedError,
  type AgentSettings,
  type Provider,
} from '../src/providers/provider.ts';
import { guardedRun, usableSettings } from '../src/workflow/model-guard.ts';
import { createTestApp, LOCAL_HEADERS, ORIGIN } from './app-support.ts';
import { connectCliProvider, createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;

beforeEach(async () => {
  t = await createTestDb();
  await connectCliProvider(t, 'claude');
});

afterEach(async () => {
  await t.cleanup();
});

const option = (id: string, label: string) => ({ id, label, description: null });
const agentDefault = (description: string) => ({
  id: 'default',
  label: 'Default (recommended)',
  description,
});
const BEFORE_UPDATE = [
  agentDefault('Opus 5.5'),
  option('opus', 'Opus 5.5'),
  option('sonnet', 'Sonnet 5.5'),
];
const AFTER_UPDATE = [
  agentDefault('Opus 5.6'),
  option('opus', 'Opus 5.6'),
  option('claude-opus-5-5', 'Opus 5.5'),
  option('claude-fable-5-2', 'Fable 5.2'),
  option('sonnet', 'Sonnet 5.6'),
  option('claude-sonnet-5-5', 'Sonnet 5.5'),
];

const offer = (models: CapabilityOption[]) =>
  saveCapabilities(t.db, t.workspaceId, {
    provider: 'claude',
    models,
    efforts: [option('medium', 'Medium')],
    defaultModel: 'default',
  });

async function newChatModel(): Promise<string | null | undefined> {
  const id = randomUUID();
  await createConversation(t.db, t.workspaceId, id);
  return (await resolveRunTarget({ db: t.db, workspaceId: t.workspaceId }, id)).model;
}

const AS_LISTED = [
  agentDefault('Opus'),
  option('opus', 'Opus 5.6'),
  option('fable', 'Fable 5.2'),
  option('sonnet', 'Sonnet 5.6'),
  option('haiku', 'Haiku 5.5'),
];
const REFUSES_OPUS_56 = ['default', 'opus', 'claude-opus-5-6'];

function refusing(
  refused: readonly string[],
  tried: (string | null)[],
  runsOn: Readonly<Record<string, string>>,
): Provider {
  return {
    name: 'claude',
    async *run(turn) {
      const model = turn.settings.model;
      tried.push(model);
      const ranOn = model === null ? undefined : runsOn[model];
      if (ranOn) yield { kind: 'session_settings', model: ranOn, effort: null, mode: null };
      if (model !== null && refused.includes(model)) {
        throw new ModelRejectedError('Claude', null, 'must have data retention enabled');
      }
      yield { kind: 'text_delta', delta: 'Done.' };
    },
  };
}

async function turnOn(
  model: string,
  refused: readonly string[],
  runsOn: Readonly<Record<string, string>> = {},
  beforeRefusal: () => Promise<unknown> = async () => undefined,
) {
  const { runId } = await startChat(t, 'Keep building');
  await beforeRefusal();
  const tried: (string | null)[] = [];
  const settings: AgentSettings = { method: 'cli', model, modelLabel: null, effort: null };
  const turn = {
    runId,
    prompt: 'Keep building',
    history: [],
    settings,
    signal: new AbortController().signal,
  };
  const guard = {
    db: t.db,
    workspaceId: t.workspaceId,
    provider: 'claude',
    runId,
    append: async () => undefined,
  };
  const outputs = [];
  for await (const output of guardedRun(guard, refusing(refused, tried, runsOn), turn as never)) {
    outputs.push(output);
  }
  return { tried, outputs };
}

async function chat(model?: string) {
  const id = randomUUID();
  await createConversation(t.db, t.workspaceId, id);
  const app = createTestApp(t, { fixedRunProvider: null });
  const call = (method: 'patch' | 'post', path: string, body: object) =>
    request(app)[method](path).set(LOCAL_HEADERS).set('Origin', ORIGIN).send(body);
  await call('patch', `/api/conversations/${id}/settings`, {
    provider: 'claude',
    ...(model ? { model } : {}),
  }).expect(200);
  return async () => {
    const sent = await call('post', `/api/conversations/${id}/messages`, {
      id: randomUUID(),
      content: 'Keep building',
    }).expect(201);
    return sent.body.run.model as string | null;
  };
}

const defaultModel = async () =>
  (await getCapabilities(t.db, t.workspaceId, 'claude'))?.defaultModel;

describe('Claude chats when Opus 5.6 arrives', () => {
  it('start on the model Claude defaults to, or on the first everyday model it lists', async () => {
    await offer(AFTER_UPDATE);
    expect(await newChatModel()).toBe('default');
    const named = AFTER_UPDATE.filter(({ id }) => id !== 'default');
    await offer(named);
    expect(await newChatModel()).toBe('opus');
    await offer(named.filter(({ id }) => id !== 'opus' && id !== 'sonnet'));
    expect(await newChatModel()).toBe('claude-opus-5-5');
  });

  it('keep a model the user picked, in the chat and in Settings', async () => {
    await offer(AFTER_UPDATE);
    const picked = await chat('claude-opus-5-5');
    expect(await picked()).toBe('claude-opus-5-5');
    const sonnet = await chat('claude-sonnet-5-5');
    expect(await sonnet()).toBe('claude-sonnet-5-5');

    await t.db.query(`UPDATE provider_connections SET model = 'claude-opus-5-5'`);
    const settings = await chat();
    expect(await settings()).toBe('claude-opus-5-5');
  });

  it('keep a picked alias as typed across the update', async () => {
    await offer(BEFORE_UPDATE);
    const send = await chat('sonnet');
    expect(await send()).toBe('sonnet');
    await offer(AFTER_UPDATE);
    expect(await (await chat('sonnet'))()).toBe('sonnet');
  });

  it.each(['default', 'opus'])(
    'move from a refused %s to Opus 5.5 in the same turn and start there afterwards',
    async (model) => {
      await offer(AFTER_UPDATE);
      expect(await defaultModel()).toBe('opus');
      const { tried, outputs } = await turnOn(model, ['default', 'opus']);
      expect(tried).toEqual([model, 'claude-opus-5-5']);
      expect(outputs).toEqual([{ kind: 'text_delta', delta: 'Done.' }]);
      expect(await defaultModel()).toBe('claude-opus-5-5');
      expect(await newChatModel()).toBe('claude-opus-5-5');
    },
  );
});

describe('Claude refusing Opus 5.6 with the rows Claude Code 2.1.354 lists', () => {
  const offerReported = (models: CapabilityOption[]) =>
    saveCapabilities(t.db, t.workspaceId, {
      provider: 'claude',
      models,
      efforts: [option('medium', 'Medium')],
      defaultModel: 'default',
      access: { reported: true, unlisted: [], account: null },
    });
  const rejected = async () =>
    (await loadAccess(t.db, t.workspaceId, 'claude'))?.rejected.map(({ id }) => id).sort();

  it.each(['default', 'opus'])(
    'moves a refused %s to an Opus 5.5 it does not list, and can pick it afterwards',
    async (model) => {
      await offerReported(AS_LISTED);
      expect((await turnOn(model, REFUSES_OPUS_56)).tried).toEqual([model, 'claude-opus-5-5']);
      expect(await rejected()).toEqual(['default', 'opus']);
      const offered = await getCapabilities(t.db, t.workspaceId, 'claude');
      expect(offered?.defaultModel).toBe('claude-opus-5-5');
      expect(offered?.models.find(({ id }) => id === 'default')?.switchTo).toEqual({
        id: 'claude-opus-5-5',
        label: 'Opus 5.5',
      });
      expect(await newChatModel()).toBe('claude-opus-5-5');
      expect(await (await chat('claude-opus-5-5'))()).toBe('claude-opus-5-5');
      const saved = await updateProviderDefaults(t.db, t.workspaceId, 'claude', {
        model: 'claude-opus-5-5',
      });
      expect(saved.model).toBe('claude-opus-5-5');
    },
  );

  it('uses a listed Opus 5.5 rather than adding it a second time', async () => {
    await offerReported([...AS_LISTED, option('claude-opus-5-5', 'Opus 5.5')]);
    expect((await turnOn('default', REFUSES_OPUS_56)).tried).toEqual([
      'default',
      'claude-opus-5-5',
    ]);
    const models = (await getCapabilities(t.db, t.workspaceId, 'claude'))?.models ?? [];
    expect(models.filter(({ label }) => label === 'Opus 5.5')).toHaveLength(1);
  });

  it('offers no unlisted Opus 5.5 until Opus 5.6 is refused', async () => {
    await offerReported(AS_LISTED);
    const offered = await getCapabilities(t.db, t.workspaceId, 'claude');
    expect(offered?.models.map(({ id }) => id)).toEqual(AS_LISTED.map(({ id }) => id));
    expect(await newChatModel()).toBe('default');
  });

  it('remembers a refused full id that Claude ran as its alias', async () => {
    await offerReported(AS_LISTED);
    const runsOn = { 'claude-opus-5-6': 'opus' };
    const { tried } = await turnOn('claude-opus-5-6', REFUSES_OPUS_56, runsOn);
    expect(tried).toEqual(['claude-opus-5-6', 'claude-opus-5-5']);
    expect(await rejected()).toEqual(['claude-opus-5-6', 'default', 'opus']);
    const next = await usableSettings(t.db, t.workspaceId, 'claude', {
      method: 'cli',
      model: 'claude-opus-5-6',
      modelLabel: null,
      effort: null,
    });
    expect(next.settings.model).toBe('claude-opus-5-5');
    expect(next.change?.from.label).toBe('Opus 5.6');
  });

  it('remembers the alias when Claude reports the full id it refused', async () => {
    await offerReported(AS_LISTED);
    const runsOn = { 'claude-opus-5-6': 'claude-opus-5-6' };
    const { tried } = await turnOn('claude-opus-5-6', REFUSES_OPUS_56, runsOn);
    expect(tried).toEqual(['claude-opus-5-6', 'claude-opus-5-5']);
    expect(await rejected()).toEqual(['claude-opus-5-6', 'default', 'opus']);
    expect(await defaultModel()).toBe('claude-opus-5-5');
  });

  it('marks a model once when the turn asked for Default and Claude reports the full id', async () => {
    await offerReported(AS_LISTED);
    await turnOn('default', REFUSES_OPUS_56, { default: 'claude-opus-5-6' });
    expect(await rejected()).toEqual(['claude-opus-5-6', 'default', 'opus']);
  });

  it('refuses the long-context variant along with the plain model', async () => {
    await offerReported([...AS_LISTED, option('opus[1m]', 'Opus 5.6')]);
    await turnOn('opus', REFUSES_OPUS_56);
    expect(await rejected()).toEqual(['default', 'opus', 'opus[1m]']);
  });

  it('keeps the plain alias when only the long-context variant is refused', async () => {
    await offerReported(AS_LISTED);
    await turnOn('claude-opus-5-6[1m]', ['claude-opus-5-6[1m]']);
    expect(await rejected()).toEqual(['claude-opus-5-6[1m]', 'default']);
  });

  it('retries but marks nothing when the user reconnected after the turn started', async () => {
    await offerReported(AS_LISTED);
    const reconnected = () => connectCliProvider(t, 'claude');
    const { tried } = await turnOn('default', REFUSES_OPUS_56, {}, reconnected);
    expect(tried).toEqual(['default', 'claude-opus-5-5']);
    expect(await rejected()).toEqual([]);
  });

  it('keeps the whole refused group when an account report overlaps the refusal', async () => {
    await offerReported(AS_LISTED);
    let overlapped = false;
    const query = async (text: string, values: unknown[]) => {
      const result = await t.db.query(text, values);
      if (!overlapped && text.includes('FROM provider_model_access')) {
        overlapped = true;
        await turnOn('default', REFUSES_OPUS_56);
      }
      return result;
    };
    await recordAccount({ query } as unknown as TestDb['db'], t.workspaceId, 'claude', {
      kind: 'account',
      label: 'Claude Max',
      plan: 'max',
    });
    expect(await rejected()).toEqual(['default', 'opus']);
  });

  it('stops asking for Opus 5.5 where Claude refuses it or runs Opus 5.6 instead', async () => {
    await offerReported(AS_LISTED);
    const stuck = { 'claude-opus-5-5': 'default' };
    await expect(turnOn('default', [...REFUSES_OPUS_56, 'claude-opus-5-5'], stuck)).rejects.toThrow(
      "can't use",
    );
    expect(await rejected()).toEqual(['claude-opus-5-5', 'default', 'opus']);
    expect(await newChatModel()).toBe('sonnet');
  });
});

describe('connecting Claude with an API key', () => {
  const connect = (ids: [string, string][]) =>
    saveConnection(t.db, t.workspaceId, 'claude', {
      method: 'api_key',
      detail: 'sk-ant-…',
      summary: '',
      models: ids.map(([id, label]) => ({ id, label })),
    });

  it('saves the everyday model rather than the first one listed, and keeps it on reconnect', async () => {
    const fable: [string, string] = ['claude-fable-5-2', 'Claude Fable 5.2'];
    const opus55: [string, string] = ['claude-opus-5-5', 'Claude Opus 5.5'];
    const opus56: [string, string] = ['claude-opus-5-6', 'Claude Opus 5.6'];
    expect((await connect([fable, opus55])).model).toBe('claude-opus-5-5');
    expect((await connect([opus56, fable, opus55])).model).toBe('claude-opus-5-5');
    await t.db.query('UPDATE provider_connections SET model = NULL');
    expect((await connect([fable, opus55, opus56])).model).toBe('claude-opus-5-6');
  });
});

describe('reconnecting Claude Code, which reports no model list', () => {
  const reconnect = () =>
    saveConnection(t.db, t.workspaceId, 'claude', {
      method: 'cli',
      detail: 'claude 2.1.354',
      summary: '',
      models: [],
    });
  const savedModel = async () =>
    (await t.db.query<{ model: string | null }>('SELECT model FROM provider_connections')).rows[0]
      ?.model;

  beforeEach(async () => {
    await reconnect();
    await updateProviderDefaults(t.db, t.workspaceId, 'claude', { model: 'claude-opus-5-5' });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps a saved Opus 5.5 that Claude runs without listing', async () => {
    expect((await reconnect()).model).toBe('claude-opus-5-5');
  });

  it('drops it once it is retired', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-01T00:00:00Z') });
    await reconnect();
    expect(await savedModel()).toBeNull();
  });
});
