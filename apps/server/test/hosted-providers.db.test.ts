import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setProviderKey } from '../src/hosted/providers.ts';
import type { Db } from '../src/persistence/db.ts';
import { saveHostedSecret } from '../src/hosted/set-secret.ts';
import { memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import { fakeIssuer, type FakeIssuer } from './fake-oidc-issuer.ts';
import { createHostedApp, hostedRequest, signIn, type HostedApp } from './hosted-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const CLAUDE_KEY = 'sk-ant-api03-never-shown';
const ZAI_KEY = 'zai.never-shown-0123456789';

let t: TestDb;
let issuer: FakeIssuer;
let secrets: SecretStore;
let cloneRoot: string;

beforeEach(async () => {
  t = await createTestDb();
  issuer = fakeIssuer();
  secrets = memorySecretStore();
  cloneRoot = await realpath(await mkdtemp(join(tmpdir(), 'spark-hosted-providers-')));
});

afterEach(async () => {
  await t.cleanup();
  await rm(cloneRoot, { recursive: true, force: true });
});

function app(testAgent = false): HostedApp {
  return createHostedApp(t, issuer, {
    secrets,
    ...(testAgent ? {} : { fixedRunProvider: null }),
    hostedRuns: {
      settings: {
        agent: { name: 'spark-agent', home: '/home/spark-agent' },
        workDir: null,
        repositories: [],
        testAgent,
      },
      cloneRoot,
    },
  });
}

function setKey(server: HostedApp, cookie: string | null, provider: string, key: string) {
  return hostedRequest(server, 'put', `/api/spark-run/providers/${provider}/key`, cookie).send({
    key,
  });
}

async function auditRows() {
  const { rows } = await t.db.query<{ email: string; action: string; detail: unknown }>(
    `SELECT email, action, detail FROM hosted_audit WHERE workspace_id = $1 ORDER BY created_at`,
    [t.workspaceId],
  );
  return rows;
}

describe('managing AI provider keys', () => {
  it('lets an admin set, replace and remove a key without ever showing it', async () => {
    const server = app();
    const admin = await signIn(server, issuer, 'admin@example.com');
    const empty = await hostedRequest(server, 'get', '/api/spark-run/providers', admin.cookie)
      .expect(200)
      .expect('Cache-Control', 'no-store');
    expect(empty.body.providers).toEqual([
      { id: 'claude', name: 'Claude', keySet: false, setBy: null, setAt: null },
      { id: 'zai', name: 'Z.ai', keySet: false, setBy: null, setAt: null },
    ]);

    const saved = await setKey(server, admin.cookie, 'zai', `  ${ZAI_KEY} `).expect(200);
    expect(saved.body.providers[1]).toMatchObject({
      id: 'zai',
      keySet: true,
      setBy: 'Test Member',
      setAt: expect.any(String),
    });
    expect(await secrets.get('hosted:zai')).toBe(ZAI_KEY);
    expect(JSON.stringify(saved.body)).not.toContain(ZAI_KEY);

    await setKey(server, admin.cookie, 'claude', CLAUDE_KEY).expect(200);
    await setKey(server, admin.cookie, 'claude', `${CLAUDE_KEY}-2`).expect(200);
    expect(await secrets.get('hosted:claude')).toBe(`${CLAUDE_KEY}-2`);
    await saveHostedSecret(secrets, 'claude', `${CLAUDE_KEY}-cli`);
    const fromCli = await hostedRequest(server, 'get', '/api/spark-run/providers', admin.cookie);
    expect(fromCli.body.providers[0]).toMatchObject({ keySet: true, setBy: null, setAt: null });

    const removed = await hostedRequest(
      server,
      'delete',
      '/api/spark-run/providers/zai/key',
      admin.cookie,
    ).expect(200);
    expect(removed.body.providers[1]).toMatchObject({ keySet: false, setBy: null });
    expect(await secrets.get('hosted:zai')).toBeNull();

    const audit = await auditRows();
    expect(audit.map((row) => [row.action, row.detail])).toEqual([
      ['provider_key_set', { provider: 'zai' }],
      ['provider_key_set', { provider: 'claude' }],
      ['provider_key_set', { provider: 'claude' }],
      ['provider_key_removed', { provider: 'zai' }],
    ]);
    expect(audit.every((row) => row.email === 'admin@example.com')).toBe(true);
    const everything = JSON.stringify(
      (await t.db.query(`SELECT * FROM hosted_audit`)).rows.concat(
        (await t.db.query(`SELECT * FROM hosted_provider_keys`)).rows,
      ),
    );
    expect(everything).not.toMatch(/never-shown/);
  });

  it('refuses a malformed key without echoing it, and an unknown provider', async () => {
    const server = app();
    const admin = await signIn(server, issuer, 'admin@example.com');
    for (const key of ['two words-secret', 'line\nbreak-secret', '', '   ', 'x'.repeat(4097)]) {
      const refused = await setKey(server, admin.cookie, 'claude', key).expect(400);
      expect(JSON.stringify(refused.body)).not.toContain('secret');
    }
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = await hostedRequest(
      server,
      'put',
      '/api/spark-run/providers/claude/key',
      admin.cookie,
    )
      .set('Content-Type', 'application/json')
      .send(`{"key": "${CLAUDE_KEY}`)
      .expect(400);
    expect(broken.body.error).toBe('The request body is not valid JSON.');
    expect(JSON.stringify(broken.body)).not.toContain(CLAUDE_KEY);
    expect(JSON.stringify(logged.mock.calls)).not.toContain(CLAUDE_KEY);
    logged.mockRestore();
    await setKey(server, admin.cookie, 'codex', CLAUDE_KEY).expect(404);
    await hostedRequest(server, 'put', '/api/spark-run/providers/claude/key', admin.cookie)
      .send({ key: CLAUDE_KEY, extra: true })
      .expect(400);
    expect(await secrets.get('hosted:claude')).toBeNull();
    expect(await auditRows()).toEqual([]);
  });

  it('changes no key when its audit entry can’t be written', async () => {
    const server = app();
    const admin = await signIn(server, issuer, 'admin@example.com');
    await setKey(server, admin.cookie, 'zai', ZAI_KEY).expect(200);
    const before = await secrets.get('hosted:zai:key-id');
    await t.db.query(
      `ALTER TABLE hosted_audit ADD CONSTRAINT no_more_audit CHECK (false) NOT VALID`,
    );
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await setKey(server, admin.cookie, 'zai', `${ZAI_KEY}-new`).expect(500);
      await hostedRequest(server, 'delete', '/api/spark-run/providers/zai/key', admin.cookie)
        .send({})
        .expect(500);
      expect(JSON.stringify(logged.mock.calls)).not.toContain('never-shown');
    } finally {
      logged.mockRestore();
      await t.db.query(`ALTER TABLE hosted_audit DROP CONSTRAINT no_more_audit`);
    }
    expect(await secrets.get('hosted:zai')).toBe(ZAI_KEY);
    expect(await secrets.get('hosted:zai:key-id')).toBe(before);
    expect((await auditRows()).map((row) => row.action)).toEqual(['provider_key_set']);
    const shown = await hostedRequest(server, 'get', '/api/spark-run/providers', admin.cookie);
    expect(shown.body.providers[1]).toMatchObject({ keySet: true, setBy: 'Test Member' });
  });

  it('keeps members and signed-out people out', async () => {
    const server = app();
    const member = await signIn(server, issuer);
    await hostedRequest(server, 'get', '/api/spark-run/providers', member.cookie).expect(403);
    await setKey(server, member.cookie, 'claude', CLAUDE_KEY).expect(403);
    await hostedRequest(server, 'delete', '/api/spark-run/providers/claude/key', member.cookie)
      .send({})
      .expect(403);
    await hostedRequest(server, 'get', '/api/spark-run/providers', null).expect(401);
    await setKey(server, null, 'claude', CLAUDE_KEY).expect(401);
    expect(await secrets.get('hosted:claude')).toBeNull();
    expect(await auditRows()).toEqual([]);
  });
});

function startBody(agent?: string, model?: string) {
  return {
    id: randomUUID(),
    messageId: randomUUID(),
    task: 'Fix the footer',
    repositoryId: null,
    ...(agent ? { agent } : {}),
    ...(model ? { model } : {}),
  };
}

async function chatOf(id: string) {
  const { rows } = await t.db.query<{ provider: string; overrides: unknown }>(
    `SELECT provider, overrides FROM conversations WHERE id = $1`,
    [id],
  );
  return rows[0];
}

describe('choosing the agent for a run', () => {
  it('offers only providers with a key and refuses one without', async () => {
    const server = app();
    const member = await signIn(server, issuer);
    const none = await hostedRequest(server, 'get', '/api/spark-run/new-run', member.cookie);
    expect(none.body).toMatchObject({ canStart: false, agents: [] });
    expect(none.body.reason).toMatch(/AI provider key/);

    await secrets.set('hosted:zai', ZAI_KEY);
    const options = await hostedRequest(server, 'get', '/api/spark-run/new-run', member.cookie);
    expect(options.body.canStart).toBe(true);
    expect(options.body.agents.map((agent: { id: string }) => agent.id)).toEqual(['zai']);

    const refused = await hostedRequest(server, 'post', '/api/spark-run/new-run', member.cookie)
      .send(startBody('claude'))
      .expect(503);
    expect(refused.body.error).toMatch(/no Claude key/);

    const body = startBody('zai', 'haiku');
    await hostedRequest(server, 'post', '/api/spark-run/new-run', member.cookie)
      .send(body)
      .expect(201);
    expect(await chatOf(body.id)).toEqual({
      provider: 'zai',
      overrides: { zai: { level: 'hands-off', model: 'haiku', agentMode: 'acceptEdits' } },
    });
    const { rows } = await t.db.query<{ provider: string; model: string; agent_mode: string }>(
      `SELECT provider, model, agent_mode FROM runs WHERE conversation_id = $1`,
      [body.id],
    );
    expect(rows).toEqual([{ provider: 'zai', model: 'haiku', agent_mode: 'acceptEdits' }]);

    const unnamed = startBody();
    await hostedRequest(server, 'post', '/api/spark-run/new-run', member.cookie)
      .send(unnamed)
      .expect(201);
    expect((await chatOf(unnamed.id))?.provider).toBe('zai');

    await hostedRequest(server, 'post', '/api/spark-run/new-run', member.cookie)
      .send(startBody('zai', 'opus-9'))
      .expect(400);
  });

  it('refuses a follow-up once its provider’s key is removed', async () => {
    const server = app();
    await secrets.set('hosted:claude', CLAUDE_KEY);
    const member = await signIn(server, issuer);
    const body = startBody();
    await hostedRequest(server, 'post', '/api/spark-run/new-run', member.cookie)
      .send(body)
      .expect(201);
    expect(await chatOf(body.id)).toEqual({
      provider: 'claude',
      overrides: { claude: { level: 'hands-off' } },
    });
    await secrets.delete('hosted:claude');
    const refused = await hostedRequest(
      server,
      'post',
      `/api/spark-run/chats/${body.id}/messages`,
      member.cookie,
    )
      .send({ messageId: randomUUID(), text: 'And the header' })
      .expect(503);
    expect(refused.body.error).toMatch(/no Claude key/);
  });

  it('runs the test agent for either choice without any key', async () => {
    const server = app(true);
    const member = await signIn(server, issuer);
    const options = await hostedRequest(server, 'get', '/api/spark-run/new-run', member.cookie);
    expect(options.body.agents.map((agent: { id: string }) => agent.id)).toEqual(['claude', 'zai']);
    for (const agent of ['claude', 'zai']) {
      const body = startBody(agent);
      await hostedRequest(server, 'post', '/api/spark-run/new-run', member.cookie)
        .send(body)
        .expect(201);
      expect((await chatOf(body.id))?.provider).toBe(agent);
    }
  });
});

describe('overlapping and late changes', () => {
  it('keeps the later key when an earlier overlapping change fails', async () => {
    await secrets.set('hosted:zai', 'zai-before');
    const missingUser = {
      kind: 'hosted' as const,
      user: { id: randomUUID(), email: 'gone@example.com', name: 'Gone', role: 'admin' as const },
    };
    const slow = Object.create(t.db) as Db;
    slow.connect = (async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      return t.db.connect();
    }) as Db['connect'];
    const results = await Promise.allSettled([
      setProviderKey(slow, t.workspaceId, secrets, missingUser, 'zai', 'zai-failed'),
      setProviderKey(t.db, t.workspaceId, secrets, { kind: 'local' }, 'zai', 'zai-after'),
    ]);
    expect(
      results.map((result) => (result.status === 'rejected' ? String(result.reason) : 'ok')),
    ).toEqual([expect.stringMatching(/foreign key/), 'ok']);
    expect(await secrets.get('hosted:zai')).toBe('zai-after');
    const { rows } = await t.db.query<{ key_id: string }>(
      `SELECT key_id FROM hosted_provider_keys WHERE provider = 'zai'`,
    );
    expect(rows).toEqual([{ key_id: await secrets.get('hosted:zai:key-id') }]);
  });

  it('refuses a run when the last key goes after the availability check', async () => {
    let asked = 0;
    const vanishing: SecretStore = {
      ...secrets,
      get: async (id) => {
        if (id !== 'hosted:claude') return secrets.get(id);
        asked += 1;
        return asked === 1 ? CLAUDE_KEY : null;
      },
    };
    secrets = vanishing;
    const server = app();
    const member = await signIn(server, issuer);
    const refused = await hostedRequest(server, 'post', '/api/spark-run/new-run', member.cookie)
      .send(startBody())
      .expect(503);
    expect(refused.body.error).toMatch(/no AI provider key/);
    expect((await t.db.query(`SELECT 1 FROM runs`)).rowCount).toBe(0);
  });
});
