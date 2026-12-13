import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyChatAgent } from '../src/persistence/chat-settings.ts';
import { saveCapabilities } from '../src/persistence/capability-snapshot.ts';
import { createConversation } from '../src/persistence/conversations.ts';
import { loadRunInput } from '../src/workflow/run-input.ts';
import { createTestApp, ORIGIN, LOCAL_HEADERS } from './app-support.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let app: ReturnType<typeof createTestApp>;

beforeEach(async () => {
  t = await createTestDb();
  app = createTestApp(t, { fixedRunProvider: null });
  await connectCliProvider(t, 'claude');
  await saveCapabilities(t.db, t.workspaceId, {
    provider: 'claude',
    models: [
      { id: 'default', label: 'Default (recommended)', description: 'Opus 5.5' },
      { id: 'opus', label: 'Opus 5.5', description: 'Opus 5.5' },
      { id: 'haiku', label: 'Haiku', description: 'Haiku 5.5' },
    ],
    efforts: [],
    defaultModel: 'opus',
    options: [],
  });
  await t.db.query(
    `UPDATE provider_connections SET model = 'haiku' WHERE workspace_id = $1 AND provider = 'claude'`,
    [t.workspaceId],
  );
});

afterEach(async () => {
  await t.cleanup();
});

const send = (method: 'get' | 'patch' | 'post', path: string, body?: object) => {
  const call = request(app)[method](path).set(LOCAL_HEADERS).set('Origin', ORIGIN);
  return body ? call.send(body) : call;
};

async function chat(): Promise<string> {
  const id = randomUUID();
  await createConversation(t.db, t.workspaceId, id);
  await send('patch', `/api/conversations/${id}/settings`, { provider: 'claude' }).expect(200);
  return id;
}

async function storedModel(id: string): Promise<unknown> {
  const { rows } = await t.db.query<{ overrides: Record<string, Record<string, unknown>> }>(
    'SELECT overrides FROM conversations WHERE id = $1',
    [id],
  );
  const claude = rows[0]?.overrides.claude ?? {};
  return 'model' in claude ? claude.model : 'unset';
}

async function turn(id: string) {
  const sent = await send('post', `/api/conversations/${id}/messages`, {
    id: randomUUID(),
    content: 'Hi',
  }).expect(201);
  const { rows } = await t.db.query<{ model: string | null }>(
    'SELECT model FROM runs WHERE id = $1',
    [sent.body.run.id],
  );
  const input = await loadRunInput(t.db, sent.body.run.id);
  return { stored: rows[0]?.model, sentToAgent: input.settings.model };
}

describe("the agent's default model", () => {
  it('is stored as no model, not as the word default, and still reaches the agent as its default', async () => {
    const id = await chat();
    const picked = await send('patch', `/api/conversations/${id}/settings`, {
      model: 'default',
    }).expect(200);

    expect(picked.body.model).toBeNull();
    expect(await storedModel(id)).toBeNull();
    expect(await turn(id)).toEqual({ stored: null, sentToAgent: 'default' });
  });

  it('reads an earlier saved "default" as no model', async () => {
    const id = await chat();
    await t.db.query(`UPDATE conversations SET overrides = $2 WHERE id = $1`, [
      id,
      JSON.stringify({ claude: { model: 'default' } }),
    ]);

    const detail = await send('get', `/api/conversations/${id}`).expect(200);
    expect(detail.body.settings.model).toBeNull();
    expect(await turn(id)).toEqual({ stored: null, sentToAgent: 'default' });
  });

  it('keeps the Settings model for a chat that chose nothing', async () => {
    const id = await chat();
    expect(await storedModel(id)).toBe('unset');
    expect(await turn(id)).toEqual({ stored: 'haiku', sentToAgent: 'haiku' });
  });

  it('carries a Default pick to a chat continued from it', async () => {
    const id = await chat();
    await send('patch', `/api/conversations/${id}/settings`, { model: 'default' }).expect(200);
    const next = randomUUID();
    await createConversation(t.db, t.workspaceId, next);
    await copyChatAgent(t.db, id, next);

    expect(await storedModel(next)).toBeNull();
    expect(await turn(next)).toEqual({ stored: null, sentToAgent: 'default' });
  });

  it('leaves a chat continued from one that chose nothing on the Settings model', async () => {
    const id = await chat();
    await t.db.query(
      `UPDATE provider_connections SET model = NULL WHERE workspace_id = $1 AND provider = 'claude'`,
      [t.workspaceId],
    );
    const next = randomUUID();
    await createConversation(t.db, t.workspaceId, next);
    await copyChatAgent(t.db, id, next);

    expect(await storedModel(next)).toBe('unset');
  });

  it('leaves a chat continued from one that chose nothing following later Settings changes', async () => {
    const id = await chat();
    const next = randomUUID();
    await createConversation(t.db, t.workspaceId, next);
    await copyChatAgent(t.db, id, next);
    expect(await storedModel(next)).toBe('unset');

    await t.db.query(
      `UPDATE provider_connections SET model = 'opus' WHERE workspace_id = $1 AND provider = 'claude'`,
      [t.workspaceId],
    );
    expect(await turn(next)).toEqual({ stored: 'opus', sentToAgent: 'opus' });
  });

  it('carries a named model pick to a chat continued from it', async () => {
    const id = await chat();
    await send('patch', `/api/conversations/${id}/settings`, { model: 'opus' }).expect(200);
    const next = randomUUID();
    await createConversation(t.db, t.workspaceId, next);
    await copyChatAgent(t.db, id, next);

    expect(await storedModel(next)).toBe('opus');
  });
});
