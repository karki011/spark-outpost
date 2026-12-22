import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { customAgentSchema } from '@spark-outpost/contracts';
import { memorySecretStore } from '../src/setup/secrets.ts';
import { createTestApp, LOCAL_HEADERS, ORIGIN } from './app-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const FIXTURE = join(import.meta.dirname, 'fake-custom-agent.ts');
let t: TestDb;
let app: ReturnType<typeof createTestApp>;

beforeEach(async () => {
  t = await createTestDb();
  app = createTestApp(t, { secrets: memorySecretStore(), fixedRunProvider: null });
});

afterEach(async () => {
  await t.cleanup();
});

const post = (path: string, body: object = {}) =>
  request(app).post(path).set(LOCAL_HEADERS).set('Origin', ORIGIN).send(body);

async function addAgent(env: Record<string, string> = {}) {
  const response = await post('/api/custom-agents', {
    name: 'Kiro',
    command: process.execPath,
    args: [FIXTURE],
    env: { KIRO_TOKEN: 'sk-live-0123456789abcdef0123', ...env },
  }).expect(201);
  return customAgentSchema.parse(response.body);
}

describe('signing in to a custom agent', () => {
  it('asks for a test first, since the sign-in methods come from it', async () => {
    const agent = await addAgent();

    const response = await post(`/api/custom-agents/${agent.id}/sign-in`, { methodId: 'login' });

    expect(response.status).toBe(409);
  });

  it('opens a terminal with the agent’s own sign-in command and no secret in the line', async () => {
    const agent = await addAgent();
    await post(`/api/custom-agents/${agent.id}/test`).expect(200);

    const response = await post(`/api/custom-agents/${agent.id}/sign-in`, {
      methodId: 'login',
    }).expect(201);

    expect(response.body.command).toBe(`${process.execPath} ${FIXTURE} login`);
    expect(response.body.command).not.toContain('sk-live');
  });

  it('signs in through ACP when the agent has no terminal sign-in', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'spark-acp-sign-in-'));
    const agent = await addAgent({ FAKE_CUSTOM_SIGN_IN_FILE: join(folder, 'signed-in') });
    const path = `/api/custom-agents/${agent.id}`;
    const tested = await post(`${path}/test`).expect(200);
    expect(tested.body.agent.lastTest.problem).toBe('needs_sign_in');
    await post(`${path}/authenticate`, { methodId: 'login' }).expect(409);

    const waiting = post(`${path}/authenticate`, { methodId: 'agent-wait' }).then((sent) => sent);
    await vi.waitFor(async () => {
      await post(`${path}/authenticate/cancel`).expect(204);
      const settled = await Promise.race([waiting, new Promise((done) => setTimeout(done, 50))]);
      expect(settled).toMatchObject({ status: 409 });
    }, 10_000);

    const signedIn = await post(`${path}/authenticate`, { methodId: 'agent-login' }).expect(200);
    expect(signedIn.body).toMatchObject({ ok: true, agent: { lastTest: { problem: null } } });
    await rm(folder, { recursive: true, force: true });
  });

  it('refuses a method the agent offers only inside ACP', async () => {
    const agent = await addAgent();
    await post(`/api/custom-agents/${agent.id}/test`).expect(200);

    const response = await post(`/api/custom-agents/${agent.id}/sign-in`, {
      methodId: 'agent-login',
    });

    expect(response.status).toBe(409);
  });
});

describe('finishing setup with only a custom agent', () => {
  const patch = (path: string, body: object) =>
    request(app).patch(path).set(LOCAL_HEADERS).set('Origin', ORIGIN).send(body);

  it('refuses before the agent passes its test and finishes once it has', async () => {
    const agent = await addAgent();
    await patch('/api/profile', { onboardingCompleted: true }).expect(400);

    await post(`/api/custom-agents/${agent.id}/test`).expect(200);
    await patch('/api/profile', { onboardingCompleted: true }).expect(200);

    const { body } = await request(app).get('/api/setup').set(LOCAL_HEADERS);
    expect(body.profile.onboardingCompleted).toBe(true);
  });
});
