import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { customAgentListSchema, customAgentSchema } from '@spark-outpost/contracts';
import { createConversation } from '../src/persistence/conversations.ts';
import { insertCustomAgent } from '../src/persistence/custom-agents.ts';
import { updateProfile } from '../src/persistence/setup.ts';
import { customAgentSecret, memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import { loadRunInput } from '../src/workflow/run-input.ts';
import { createTestApp, LOCAL_HEADERS, ORIGIN } from './app-support.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

const FIXTURE = join(import.meta.dirname, 'fake-custom-agent.ts');
let t: TestDb;
let secrets: SecretStore;
let app: ReturnType<typeof createTestApp>;

beforeEach(async () => {
  t = await createTestDb();
  secrets = memorySecretStore();
  app = createTestApp(t, { secrets, fixedRunProvider: null });
});

afterEach(async () => {
  await t.cleanup();
});

const send = (method: 'get' | 'patch' | 'post' | 'delete', path: string, body?: object) => {
  const call = request(app)[method](path).set(LOCAL_HEADERS).set('Origin', ORIGIN);
  return method === 'get' ? call : call.send(body ?? {});
};

async function addFixtureAgent(env: Record<string, string | null> = {}) {
  const response = await send('post', '/api/custom-agents', {
    name: 'Kiro',
    command: process.execPath,
    args: [FIXTURE],
    env,
  }).expect(201);
  return customAgentSchema.parse(response.body);
}

const saveAgent = (args: string[] = []) =>
  insertCustomAgent(t.db, t.workspaceId, {
    name: 'Kiro',
    source: 'command',
    command: '/bin/kiro',
    args,
    env: {},
    secretEnvKeys: [],
  });

describe('custom agent routes', () => {
  it('saves a command agent with its secret values in the keychain only', async () => {
    const agent = await addFixtureAgent({ KIRO_REGION: 'eu', KIRO_API_KEY: 'sk-1234567890abcd' });

    expect(agent).toMatchObject({
      name: 'Kiro',
      source: 'command',
      env: { KIRO_REGION: 'eu' },
      secretEnvKeys: ['KIRO_API_KEY'],
      probe: null,
    });
    expect(JSON.stringify(agent)).not.toContain('sk-1234567890abcd');
    expect(await secrets.get(customAgentSecret(agent.id))).toBe(
      '{"KIRO_API_KEY":"sk-1234567890abcd"}',
    );
    const list = customAgentListSchema.parse((await send('get', '/api/custom-agents')).body);
    expect(list.agents.map((saved) => saved.id)).toEqual([agent.id]);
  });

  it('keeps a stored secret when an edit sends it as null', async () => {
    const agent = await addFixtureAgent({ KIRO_API_KEY: 'sk-1234567890abcd' });

    const edited = await send('patch', `/api/custom-agents/${agent.id}`, {
      name: 'Kiro CLI',
      env: { KIRO_API_KEY: null, KIRO_REGION: 'us' },
    }).expect(200);

    expect(edited.body).toMatchObject({ name: 'Kiro CLI', env: { KIRO_REGION: 'us' } });
    expect(await secrets.get(customAgentSecret(agent.id))).toBe(
      '{"KIRO_API_KEY":"sk-1234567890abcd"}',
    );
  });

  it('trusts project folders for a new agent until the user turns it off', async () => {
    const agent = await addFixtureAgent();
    expect(agent.trustProjectFolders).toBe(true);

    const edited = await send('patch', `/api/custom-agents/${agent.id}`, {
      trustProjectFolders: false,
    }).expect(200);

    expect(edited.body).toMatchObject({ trustProjectFolders: false });
    const list = customAgentListSchema.parse((await send('get', '/api/custom-agents')).body);
    expect(list.agents[0]?.trustProjectFolders).toBe(false);
  });

  it('tests an agent, saves what it reported and fills the defaults', async () => {
    const agent = await addFixtureAgent();

    const tested = await send('post', `/api/custom-agents/${agent.id}/test`).expect(200);

    expect(tested.body).toMatchObject({
      ok: true,
      problem: null,
      agent: {
        defaults: { model: 'small', mode: 'build', effort: 'medium' },
        probe: { auth: [{ id: 'login', type: 'terminal' }, { id: 'agent-login' }] },
      },
    });
  });

  it('removes an agent, its keychain entry and the default that named it', async () => {
    const agent = await addFixtureAgent({ KIRO_API_KEY: 'sk-1234567890abcd' });
    await updateProfile(t.db, t.workspaceId, {
      defaultProvider: 'acp',
      defaultAcpAgentId: agent.id,
    });

    await send('delete', `/api/custom-agents/${agent.id}`).expect(204);

    expect(await secrets.get(customAgentSecret(agent.id))).toBeNull();
    const profile = await t.db.query(
      'SELECT default_provider, default_acp_agent_id FROM profiles WHERE workspace_id = $1',
      [t.workspaceId],
    );
    expect(profile.rows[0]).toEqual({ default_provider: null, default_acp_agent_id: null });
    await send('delete', `/api/custom-agents/${agent.id}`).expect(404);
  });

  it('refuses a body with a bad environment name', async () => {
    await send('post', '/api/custom-agents', {
      name: 'Bad',
      command: '/bin/agent',
      env: { 'NOT OK': 'x' },
    }).expect(400);
  });
});

describe('chats on a custom agent', () => {
  it('saves the agent beside the provider and carries it to the run', async () => {
    await connectCliProvider(t, 'claude');
    const agent = await saveAgent(['acp']);
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);

    const settings = await send('patch', `/api/conversations/${id}/settings`, {
      provider: 'acp',
      acpAgentId: agent.id,
      model: 'large',
    }).expect(200);
    expect(settings.body).toMatchObject({
      provider: 'acp',
      acpAgentId: agent.id,
      model: 'large',
      permission: 'do',
    });

    const sent = await send('post', `/api/conversations/${id}/messages`, {
      id: randomUUID(),
      content: 'Hi',
    }).expect(201);
    expect(sent.body.run).toMatchObject({ provider: 'acp', model: 'large' });
    const input = await loadRunInput(t.db, sent.body.run.id);
    expect(input.acpAgentId).toBe(agent.id);
  });

  it('names the agent that ran each turn, also after the chat moves to another provider', async () => {
    await connectCliProvider(t, 'claude');
    const agent = await saveAgent(['acp']);
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);
    await send('patch', `/api/conversations/${id}/settings`, {
      provider: 'acp',
      acpAgentId: agent.id,
    }).expect(200);
    await send('post', `/api/conversations/${id}/messages`, {
      id: randomUUID(),
      content: 'Hi',
    }).expect(201);
    const names = async () =>
      (await send('get', `/api/conversations/${id}`).expect(200)).body.runs.map(
        (run: { agentName?: string }) => run.agentName,
      );
    expect(await names()).toEqual([agent.name]);

    await t.db.query("UPDATE runs SET status = 'succeeded', finished_at = now()");
    await send('patch', `/api/conversations/${id}/settings`, { provider: 'claude' }).expect(200);
    await send('post', `/api/conversations/${id}/messages`, {
      id: randomUUID(),
      content: 'Hi again',
    }).expect(201);
    expect(await names()).toEqual([agent.name, undefined]);
  });

  it('refuses a custom agent chat without a saved agent', async () => {
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);

    await send('patch', `/api/conversations/${id}/settings`, { provider: 'acp' }).expect(400);
  });

  it('uses a custom agent default for new chats and falls back when it is removed', async () => {
    await connectCliProvider(t, 'claude');
    const agent = await saveAgent();
    await updateProfile(t.db, t.workspaceId, {
      defaultProvider: 'acp',
      defaultAcpAgentId: agent.id,
    });
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);

    const before = await send('get', `/api/conversations/${id}`).expect(200);
    expect(before.body.settings).toMatchObject({ provider: 'acp', acpAgentId: agent.id });

    await send('delete', `/api/custom-agents/${agent.id}`).expect(204);
    const after = await send('get', `/api/conversations/${id}`).expect(200);
    expect(after.body.settings).toMatchObject({ provider: 'claude' });
    expect(after.body.settings).not.toHaveProperty('acpAgentId');
  });

  it('leaves a gated chat’s run without an agent id', async () => {
    await connectCliProvider(t, 'claude');
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id);

    const sent = await send('post', `/api/conversations/${id}/messages`, {
      id: randomUUID(),
      content: 'Hi',
    }).expect(201);

    const input = await loadRunInput(t.db, sent.body.run.id);
    expect(input).not.toHaveProperty('acpAgentId');
    const run = await t.db.query('SELECT acp_agent_id FROM runs WHERE id = $1', [sent.body.run.id]);
    expect(run.rows[0]).toEqual({ acp_agent_id: null });
  });
});
