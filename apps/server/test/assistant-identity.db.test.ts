import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  assistantSettingsViewSchema,
  remoteSwitchSchema,
  type RemoteSwitches,
} from '@spark-outpost/contracts';
import { assistantIdentity } from '../src/companion/assistant-identity.ts';
import { sparkNameClash } from '../src/crew/crew-drafts.ts';
import { ensureLocalWorkspace } from '../src/persistence/conversations.ts';
import { runMigrations } from '../src/persistence/migrate.ts';
import { remoteDecision } from '../src/remote/policy.ts';
import { createTestApp, localClient } from './app-support.ts';
import { newSpark } from './crew-workflow-support.ts';
import { migratedUpTo } from './migration-support.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

const IDENTITY_ROUTE = '/api/spark-assistant/identity';
const FACE = { shape: 'cloud', color: 'moss' };
const ALL_ON = Object.fromEntries(
  remoteSwitchSchema.options.map((name) => [name, true]),
) as RemoteSwitches;

describe('the name and face of Ask Spark', () => {
  let t: TestDb;

  beforeEach(async () => {
    t = await createTestDb();
    await connectCliProvider(t, 'claude');
    await t.db.query(
      `INSERT INTO profiles (workspace_id, display_name, default_provider, onboarding_completed_at)
       VALUES ($1, 'Test User', 'claude', now())`,
      [t.workspaceId],
    );
  });

  afterEach(async () => {
    await t.cleanup();
  });

  const api = () => localClient(createTestApp(t, { fixedRunProvider: null }));

  async function view() {
    const response = await api().get('/api/spark-assistant/settings');
    expect(response.status).toBe(200);
    return assistantSettingsViewSchema.parse(response.body);
  }

  it('starts with no name and no face, and keeps what the user saves', async () => {
    expect((await view()).identity).toEqual({ name: null, face: null });
    const saved = await api().send('put', IDENTITY_ROUTE, { name: '  Juniper  ', face: FACE });
    expect(saved.status).toBe(200);
    expect(assistantSettingsViewSchema.parse(saved.body).identity).toEqual({
      name: 'Juniper',
      face: FACE,
    });
    expect((await view()).identity).toEqual({ name: 'Juniper', face: FACE });
    const reset = await api().send('put', IDENTITY_ROUTE, { name: null, face: null });
    expect(reset.status).toBe(200);
    expect((await view()).identity).toEqual({ name: null, face: null });
  });

  it('changes only the field it is sent and refuses a save that names neither', async () => {
    await api().send('put', IDENTITY_ROUTE, { name: 'Juniper', face: FACE });
    const named = await api().send('put', IDENTITY_ROUTE, { name: 'Sorrel' });
    expect(named.status).toBe(200);
    expect((await view()).identity).toEqual({ name: 'Sorrel', face: FACE });
    const faced = await api().send('put', IDENTITY_ROUTE, { face: null });
    expect(faced.status).toBe(200);
    expect((await view()).identity).toEqual({ name: 'Sorrel', face: null });
    const cleared = await api().send('put', IDENTITY_ROUTE, { name: null });
    expect(cleared.status).toBe(200);
    expect((await view()).identity).toEqual({ name: null, face: null });
    const empty = await api().send('put', IDENTITY_ROUTE, {});
    expect([empty.status, empty.body.error]).toEqual([400, 'Send a name or a face.']);
  });

  it('refuses a name that is empty, too long or holds an @', async () => {
    for (const name of ['   ', 'x'.repeat(41), 'Jun@iper']) {
      const response = await api().send('put', IDENTITY_ROUTE, { name, face: null });
      expect([name, response.status]).toEqual([name, 400]);
    }
    expect((await view()).identity.name).toBeNull();
  });

  it('refuses a name a Spark already has, ignoring case and spaces', async () => {
    await newSpark(t, 'Code Review');
    const response = await api().send('put', IDENTITY_ROUTE, {
      name: 'code   review',
      face: null,
    });
    expect(response.status).toBe(409);
    expect(response.body.error).toBe(
      'There is already a Spark named Code Review. Pick another name.',
    );
    expect((await view()).identity.name).toBeNull();
  });

  it('refuses creating or renaming a Spark to the name Ask Spark has', async () => {
    const pip = await newSpark(t, 'Pip');
    expect((await api().send('put', IDENTITY_ROUTE, { name: 'Juniper', face: null })).status).toBe(
      200,
    );
    const refusal = 'Juniper is the name you gave Ask Spark. Pick another name.';
    const created = await api().send('post', '/api/teammates', { name: 'JUNIPER' });
    expect([created.status, created.body.error]).toEqual([409, refusal]);
    const renamed = await api().send('patch', `/api/teammates/${pip.id}`, { name: ' juniper' });
    expect([renamed.status, renamed.body.error]).toEqual([409, refusal]);
    const fromAgent = await sparkNameClash(t.db, {
      workspaceId: t.workspaceId,
      conversationId: '',
      name: 'juniper',
    });
    expect(fromAgent).toBe(refusal);
    const other = await api().send('patch', `/api/teammates/${pip.id}`, { name: 'Wren' });
    expect(other.status).toBe(200);
  });

  it('keeps the change on the Mac whatever a paired device’s switches say', () => {
    expect(remoteDecision('PUT', IDENTITY_ROUTE, ALL_ON).kind).toBe('refuse');
    expect(remoteDecision('GET', '/api/spark-assistant/settings', ALL_ON).kind).toBe('allow');
  });
});

describe('upgrading to a named Ask Spark', () => {
  const state = migratedUpTo('0351_assistant_identity.sql');

  it('leaves an existing profile on the default name and face, and takes assistant runs', async () => {
    const { db } = state;
    const workspaceId = await ensureLocalWorkspace(db);
    await db.query(
      `INSERT INTO profiles (workspace_id, display_name, default_provider)
       VALUES ($1, 'Before', 'claude')`,
      [workspaceId],
    );
    await runMigrations(db);
    expect(await assistantIdentity(db, workspaceId)).toEqual({ name: null, face: null });
    const { rows } = await db.query<{ display_name: string }>(
      'SELECT display_name FROM profiles WHERE workspace_id = $1',
      [workspaceId],
    );
    expect(rows[0]?.display_name).toBe('Before');
    await expect(
      db.query(`UPDATE profiles SET assistant_name = $2 WHERE workspace_id = $1`, [
        workspaceId,
        'x'.repeat(41),
      ]),
    ).rejects.toThrow();
    await expect(
      db.query(`UPDATE profiles SET assistant_face_shape = 'cloud' WHERE workspace_id = $1`, [
        workspaceId,
      ]),
    ).rejects.toThrow();
    const check = await db.query<{ definition: string }>(
      `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
       WHERE conname = 'workflow_runs_source_check'
         AND connamespace = current_schema()::regnamespace`,
    );
    expect(check.rows[0]?.definition).toContain("'assistant'");
  });
});
