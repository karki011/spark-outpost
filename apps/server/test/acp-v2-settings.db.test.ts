import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { acpV2Enabled } from '../src/persistence/acp-v2-settings.ts';
import { sparkPreferences } from '../src/persistence/setup.ts';
import { createTestApp, localClient } from './app-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
beforeEach(async () => {
  t = await createTestDb();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await t.cleanup();
});

async function expectPreference(enabled: boolean) {
  const { body } = await localClient(createTestApp(t)).get('/api/setup').expect(200);
  expect(body.profile.acpV2).toBe(enabled);
  expect((await sparkPreferences(t.db, t.workspaceId)).acpV2).toBe(enabled);
  expect(await acpV2Enabled(t.db, t.workspaceId)).toBe(enabled);
}

it('defaults ACP v2 off and persists opt-in across clients', async () => {
  vi.stubEnv('SPARK_ACP_V2', undefined);
  const { send } = localClient(createTestApp(t));
  await expectPreference(false);
  await send('patch', '/api/profile', { acpV2: 'true' }).expect(400);
  await send('patch', '/api/profile', { acpV2: true }).expect(200);
  await expectPreference(true);
  await send('patch', '/api/profile', { acpV2: false }).expect(200);
  await expectPreference(false);
});

it('honors the ACP v2 environment flag only until the user saves a choice', async () => {
  vi.stubEnv('SPARK_ACP_V2', '1');
  const { send } = localClient(createTestApp(t));
  await send('patch', '/api/profile', { displayName: 'Ada' }).expect(200);
  await expectPreference(true);
  await send('patch', '/api/profile', { acpV2: false }).expect(200);
  await send('patch', '/api/profile', { displayName: 'Bea' }).expect(200);
  await expectPreference(false);
});
