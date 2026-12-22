import { randomUUID } from 'node:crypto';
import type { CapabilityOption } from '@spark-outpost/contracts';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveRunTarget } from '../src/api/run-target.ts';
import { getCapabilities, saveCapabilities } from '../src/persistence/chat-settings.ts';
import { createConversation } from '../src/persistence/conversations.ts';
import { saveConnection } from '../src/persistence/setup.ts';
import {
  ModelRejectedError,
  type AgentSettings,
  type Provider,
} from '../src/providers/provider.ts';
import { guardedRun } from '../src/workflow/model-guard.ts';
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

function refusing(refused: readonly string[], tried: (string | null)[]): Provider {
  return {
    name: 'claude',
    async *run(turn) {
      const model = turn.settings.model;
      tried.push(model);
      if (model !== null && refused.includes(model)) {
        throw new ModelRejectedError('Claude', null, 'must have data retention enabled');
      }
      yield { kind: 'text_delta', delta: 'Done.' };
    },
  };
}

async function turnOn(model: string, refused: readonly string[]) {
  const { runId } = await startChat(t, 'Keep building');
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
  for await (const output of guardedRun(guard, refusing(refused, tried), turn as never)) {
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
