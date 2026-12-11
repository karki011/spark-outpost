import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gatedChatTarget, gatedRunTarget, resolveRunTarget } from '../src/api/run-target.ts';
import { ASK_SPARK_NEEDS_GATED, ensureAssistantChat } from '../src/companion/assistant.ts';
import {
  draftChatSettings,
  gatedChatSettings,
  gatedDraftSettings,
  resolveChatSettings,
  updateChatSettings,
} from '../src/persistence/chat-settings.ts';
import { createConversation } from '../src/persistence/conversations.ts';
import { insertCustomAgent } from '../src/persistence/custom-agents.ts';
import { hiddenRunProvider } from '../src/persistence/hidden-run-provider.ts';
import { updateProfile } from '../src/persistence/setup.ts';
import { createTestApp, LOCAL_HEADERS, ORIGIN } from './app-support.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

const saveAgent = () =>
  insertCustomAgent(t.db, t.workspaceId, {
    name: 'Kiro',
    source: 'command',
    command: '/bin/kiro',
    args: [],
    env: {},
    secretEnvKeys: [],
  });

async function customDefault(): Promise<string> {
  const agent = await saveAgent();
  await updateProfile(t.db, t.workspaceId, { defaultProvider: 'acp', defaultAcpAgentId: agent.id });
  return agent.id;
}

async function customChat(agentId: string): Promise<string> {
  const id = randomUUID();
  await createConversation(t.db, t.workspaceId, id);
  await updateChatSettings(t.db, id, { provider: 'acp', acpAgentId: agentId });
  return id;
}

const deps = () => ({ db: t.db, workspaceId: t.workspaceId });

describe('roles that never use a custom agent', () => {
  it('fall back to the connected gated agent when a custom agent is the default', async () => {
    await connectCliProvider(t, 'claude');
    await customDefault();

    expect((await draftChatSettings(t.db, t.workspaceId)).provider).toBe('acp');
    expect((await gatedDraftSettings(t.db, t.workspaceId)).provider).toBe('claude');
    expect((await gatedRunTarget(deps(), 'GitHub reviews')).provider).toBe('claude');
    expect(await hiddenRunProvider(t.db, t.workspaceId)).toBe('claude');
  });

  it('run a custom agent chat’s role work on a gated agent', async () => {
    await connectCliProvider(t, 'codex');
    const chat = await customChat((await saveAgent()).id);

    expect((await resolveChatSettings(t.db, chat)).provider).toBe('acp');
    expect((await gatedChatSettings(t.db, chat)).provider).toBe('codex');
    expect((await gatedChatTarget(deps(), chat, 'PR follow-up rounds')).provider).toBe('codex');
  });

  it('say which agents they need when only custom agents are connected', async () => {
    const agentId = await customDefault();
    const chat = await customChat(agentId);
    const line = 'PR follow-up rounds needs Claude, Codex, Z.ai or a Custom endpoint';

    await expect(gatedChatTarget(deps(), chat, 'PR follow-up rounds')).rejects.toThrow(line);
    await expect(gatedRunTarget(deps(), 'GitHub reviews')).rejects.toThrow(
      'GitHub reviews needs Claude, Codex, Z.ai or a Custom endpoint',
    );
    expect(await hiddenRunProvider(t.db, t.workspaceId)).toBeNull();
  });

  it('keep today’s choice when a gated agent is the default', async () => {
    await connectCliProvider(t, 'claude');
    await connectCliProvider(t, 'codex');
    await updateProfile(t.db, t.workspaceId, { defaultProvider: 'codex' });
    const chat = randomUUID();
    await createConversation(t.db, t.workspaceId, chat);

    expect((await gatedRunTarget(deps(), 'GitHub reviews')).provider).toBe('codex');
    expect(await gatedChatTarget(deps(), chat, 'PR follow-up rounds')).toEqual(
      await resolveRunTarget(deps(), chat),
    );
    expect(await hiddenRunProvider(t.db, t.workspaceId)).toBe('codex');
  });
});

describe('Ask Spark', () => {
  it('runs on the gated agent when a custom agent is the default', async () => {
    await connectCliProvider(t, 'claude');
    await customDefault();

    const id = await ensureAssistantChat(t.db, t.workspaceId);

    expect((await resolveChatSettings(t.db, id)).provider).toBe('claude');
  });

  it('still runs on Claude when Claude is the default', async () => {
    await connectCliProvider(t, 'claude');
    await connectCliProvider(t, 'codex');
    await updateProfile(t.db, t.workspaceId, { defaultProvider: 'claude' });

    const id = await ensureAssistantChat(t.db, t.workspaceId);

    expect((await resolveChatSettings(t.db, id)).provider).toBe('claude');
  });

  it('says what it needs when only custom agents are connected', async () => {
    await customDefault();
    const app = createTestApp(t, { fixedRunProvider: null });

    const response = await request(app)
      .post('/api/spark-assistant')
      .set(LOCAL_HEADERS)
      .set('Origin', ORIGIN)
      .send({})
      .expect(409);

    expect(response.body).toEqual({ error: ASK_SPARK_NEEDS_GATED });
  });
});
