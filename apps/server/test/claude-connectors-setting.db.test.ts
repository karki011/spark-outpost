import request from 'supertest';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/api/app.ts';
import { getSetupState, sparkPreferences, updateProfile } from '../src/persistence/setup.ts';
import { LOCAL_HEADERS, ORIGIN, testAppOptions } from './app-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
beforeEach(async () => {
  t = await createTestDb();
});
afterEach(async () => {
  await t.cleanup();
});

it('keeps claude.ai connectors off until the user turns them on, and keeps the choice', async () => {
  expect((await getSetupState(t.db, t.workspaceId)).profile.claudeAiConnectors).toBe(false);
  expect((await sparkPreferences(t.db, t.workspaceId)).claudeAiConnectors).toBe(false);
  await updateProfile(t.db, t.workspaceId, { claudeAiConnectors: true });
  await updateProfile(t.db, t.workspaceId, { displayName: 'Saved choice' });
  expect((await getSetupState(t.db, t.workspaceId)).profile.claudeAiConnectors).toBe(true);
  expect((await sparkPreferences(t.db, t.workspaceId)).claudeAiConnectors).toBe(true);
});

it('turns on through the profile route on this computer', async () => {
  const app = createApp(testAppOptions(t));
  const saved = await request(app)
    .patch('/api/profile')
    .set(LOCAL_HEADERS)
    .set('Origin', ORIGIN)
    .send({ claudeAiConnectors: true })
    .expect(200);
  expect(saved.body.profile.claudeAiConnectors).toBe(true);
});
