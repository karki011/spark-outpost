import { access, rm } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AcpRegistryEntry } from '@spark-outpost/contracts';
import {
  deleteCustomAgent,
  listCustomAgents,
  updateCustomAgent,
} from '../src/persistence/custom-agents.ts';
import { listRegistryAgents } from '../src/persistence/registry-agents.ts';
import { customAgentSecret } from '../src/setup/secrets.ts';
import {
  READY,
  confirmEntry,
  confirmKiro,
  installHarness,
  installKiro,
  kiroEntry,
  publish,
  type InstallHarness,
} from './agent-install-fakes.ts';
import { READY_PROBE } from './agent-install-support.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';

const HOUR = 60 * 60 * 1000;

let t: TestDb;
let h: InstallHarness;
let now: Date;

beforeEach(async () => {
  t = await createTestDb();
  now = new Date();
  h = await installHarness(t, { now: () => now });
});

afterEach(async () => {
  await h.installs.stop();
  await h.cleanup();
  await t.cleanup();
});

const agent = async () => (await listCustomAgents(t.db, t.workspaceId))[0];
const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

async function update(agentId: string) {
  publish(h, kiroEntry('3.11.0', 'b'));
  return h.installs.start({ kind: 'update', agentId, confirmed: confirmKiro('3.11.0', 'b') });
}

describe('updating an agent', () => {
  it('switches after the test and then deletes the old version', async () => {
    const agentId = await installKiro(h);
    const release = h.gate.hold('test');
    const { install } = await update(agentId);
    await eventually(async () => h.tested.length === 2);
    expect(await agent()).toMatchObject({ version: '3.10.2' });
    expect(await exists(h.folder('3.10.2'))).toBe(true);
    release();
    await h.settled(install.id);

    expect(await agent()).toMatchObject({
      id: agentId,
      version: '3.11.0',
      env: { KIRO_MODE: '3.11.0' },
      updateAvailable: null,
    });
    await eventually(async () => !(await exists(h.folder('3.10.2'))));
    expect(await exists(h.folder('3.11.0'))).toBe(true);
  });

  it('keeps the old version when the new one fails its test', async () => {
    const agentId = await installKiro(h);
    h.outcome = { problem: 'not_acp', message: 'It did not speak ACP.', probe: null };

    const failed = await h.settled((await update(agentId)).install.id);

    expect(failed?.install.failure).toMatchObject({
      step: 'testing',
      reason: 'test_failed',
      message: expect.stringContaining('Kiro 3.10.2 stays in use.') as string,
    });
    expect(await agent()).toMatchObject({ version: '3.10.2' });
    expect(await exists(h.folder('3.10.2'))).toBe(true);
    await eventually(async () => !(await exists(h.folder('3.11.0'))));
  });

  it('treats a lost sign-in as a failure only when the agent worked before', async () => {
    const signedOut = {
      problem: 'needs_sign_in' as const,
      message: 'Sign in.',
      probe: { ...READY_PROBE, models: [], current: { model: null, mode: null, effort: null } },
    };
    const agentId = await installKiro(h);
    h.outcome = signedOut;
    expect((await h.settled((await update(agentId)).install.id))?.install.state).toBe('failed');

    await updateCustomAgent(t.db, t.workspaceId, agentId, { probe: null });
    expect((await h.settled((await update(agentId)).install.id))?.install.state).toBe('done');
  });

  it('keeps the files of an update started while the failed one is still being cleaned up', async () => {
    let finishCleaning: () => void = () => undefined;
    const cleaned = new Promise<void>((resolve) => {
      finishCleaning = resolve;
    });
    const checking = vi.fn(async () => {
      await cleaned;
      return false;
    });
    await h.cleanup();
    h = await installHarness(t, { now: () => now, inUse: checking });
    const agentId = await installKiro(h);
    h.outcome = { problem: 'not_acp', message: 'It did not speak ACP.', probe: null };
    await h.settled((await update(agentId)).install.id);
    await eventually(async () => checking.mock.calls.length > 0);

    h.outcome = READY;
    const { install } = await update(agentId);
    await new Promise((resolve) => setTimeout(resolve, 300));
    finishCleaning();

    expect((await h.settled(install.id))?.install.state).toBe('done');
    await eventually(async () => !(await exists(h.folder('3.10.2'))));
    expect(await exists(h.folder('3.11.0'))).toBe(true);
  });

  it('keeps the user’s own values and defaults', async () => {
    const agentId = await installKiro(h);
    await updateCustomAgent(t.db, t.workspaceId, agentId, {
      env: { KIRO_MODE: 'mine', EXTRA: '1' },
      defaults: { model: 'large', mode: null, effort: null },
      name: 'My Kiro',
    });

    await h.settled((await update(agentId)).install.id);

    expect(await agent()).toMatchObject({
      name: 'My Kiro',
      env: { KIRO_MODE: 'mine', EXTRA: '1' },
      defaults: { model: 'large' },
    });
    expect(h.tested[1]).toMatchObject({ name: 'My Kiro', env: { KIRO_MODE: 'mine' } });
  });

  it('changes the keychain only with the switch to the new version', async () => {
    const withToken = (version: string, sha: string) => {
      const entry = kiroEntry(version, sha);
      entry.distribution.binary!['darwin-aarch64']!.env = { KIRO_TOKEN: `demo-${version}` };
      return entry;
    };
    publish(h, withToken('3.10.2', 'a'));
    const agentId = await installKiro(h);
    const saved = () => h.secrets.get(customAgentSecret(agentId));
    await eventually(async () => (await saved()) === '{"KIRO_TOKEN":"demo-3.10.2"}');
    const next = withToken('3.11.0', 'b');
    publish(h, next);
    const again = () =>
      h.installs.start({ kind: 'update', agentId, confirmed: confirmEntry(next) });

    const release = h.gate.hold('test');
    const { install } = await again();
    await eventually(async () => h.tested.length === 2);
    await h.installs.cancel(install.id);
    release();
    expect(h.tested[1]?.env).toEqual({ KIRO_TOKEN: 'demo-3.11.0' });
    expect(await saved()).toBe('{"KIRO_TOKEN":"demo-3.10.2"}');

    await h.settled((await again()).install.id);
    await eventually(async () => (await saved()) === '{"KIRO_TOKEN":"demo-3.11.0"}');
  });

  it('saves nothing when the agent is removed during its update', async () => {
    const agentId = await installKiro(h);
    const release = h.gate.hold('test');
    const { install } = await update(agentId);
    await eventually(async () => h.tested.length === 2);

    await deleteCustomAgent(t.db, t.workspaceId, agentId);
    expect(await h.installs.cancel(install.id)).toBeNull();
    release();

    await eventually(async () => !(await exists(h.folder('3.11.0'))));
    expect(await agent()).toBeUndefined();
    await eventually(async () => !(await exists(h.folder('3.10.2'))));
  });

  it('refuses an update to the installed version', async () => {
    const agentId = await installKiro(h);

    await expect(
      h.installs.start({ kind: 'update', agentId, confirmed: confirmKiro() }),
    ).rejects.toThrow('Kiro 3.10.2 is already installed.');
  });

  it('never replaces the installed copy with a version that differs only in case', async () => {
    publish(h, kiroEntry('1.0.0-rc'));
    const agentId = await installKiro(h);
    const checkedAt = () => new Date(Date.now() + 1000);
    const start = (entry: AcpRegistryEntry) => {
      h.registry.snapshot = { entries: [entry], fetchedAt: checkedAt(), stale: false };
      return h.installs.start({ kind: 'update', agentId, confirmed: confirmEntry(entry) });
    };

    await expect(start(kiroEntry('1.0.0-RC', 'b'))).rejects.toThrow('different checksum');
    await expect(start(kiroEntry('1.0.0-RC'))).rejects.toThrow('already installed');
    await h.installs.registryAgents();
    expect((await h.installs.installedAgents())[0]).toMatchObject({
      updateAvailable: null,
      updateNote: null,
    });
  });

  it('saves a failed test after a reinstall instead of the old good one', async () => {
    const agentId = await installKiro(h);
    expect((await agent())?.lastTest).toEqual({ problem: null, message: 'Kiro is ready.' });
    await rm(h.folder('3.10.2'), { recursive: true });
    h.outcome = { problem: 'cannot_run', message: 'It can’t run.', probe: null };

    const { install } = await h.installs.start({ kind: 'reinstall', agentId });
    expect((await h.settled(install.id))?.install.state).toBe('done');

    expect((await agent())?.lastTest).toEqual({ problem: 'cannot_run', message: 'It can’t run.' });
  });
});

describe('the daily check', () => {
  it('reads the registry only while a registry agent exists, once a day', async () => {
    await h.installs.checkUpdates();
    expect(h.registry.reads).toBe(0);

    await installKiro(h);
    const reads = h.registry.reads;
    await h.installs.checkUpdates();
    expect(h.registry.reads).toBe(reads);

    now = new Date(now.getTime() + 25 * HOUR);
    h.registry.snapshot = {
      entries: [kiroEntry('3.11.0', 'b')],
      fetchedAt: now,
      stale: false,
    };
    await h.installs.checkUpdates();
    expect(await agent()).toMatchObject({ version: '3.10.2', updateAvailable: '3.11.0' });
    await h.installs.checkUpdates();
    expect(h.registry.reads).toBe(reads + 1);
  });

  it('learns nothing from a stale or missing index and looks again', async () => {
    await installKiro(h);
    const before = (await listRegistryAgents(t.db, t.workspaceId))[0]?.checkedAt;
    now = new Date(now.getTime() + 25 * HOUR);
    h.registry.snapshot = {
      entries: [kiroEntry('3.11.0', 'b')],
      fetchedAt: new Date(0),
      stale: true,
    };
    await h.installs.checkUpdates();
    h.registry.snapshot = null;
    await h.installs.checkUpdates();

    const [saved] = await listRegistryAgents(t.db, t.workspaceId);
    expect(saved?.checkedAt).toBe(before);
    expect(saved?.agent.updateAvailable).toBeNull();
  });

  it('offers no update Spark could not install', async () => {
    await installKiro(h);
    const entry = kiroEntry('3.11.0');
    delete entry.distribution.binary!['darwin-aarch64']!.sha256;
    h.registry.snapshot = {
      entries: [entry],
      fetchedAt: new Date(Date.now() + 1000),
      stale: false,
    };

    const list = await h.installs.registryAgents();

    expect(list.agents[0]).toMatchObject({
      refusal: { code: 'no_checksum' },
      installed: { version: '3.10.2', updateAvailable: null },
    });
    expect((await h.installs.installedAgents())[0]?.updateNote).toMatchObject({
      kind: 'refused',
      version: '3.11.0',
      refusal: { code: 'no_checksum' },
    });
  });

  it('says when the registry no longer lists an installed agent', async () => {
    await installKiro(h);
    const fetchedAt = new Date(Date.now() + 1000);
    h.registry.snapshot = { entries: [], fetchedAt, stale: false };

    await h.installs.registryAgents();

    expect((await h.installs.installedAgents())[0]?.updateNote).toEqual({ kind: 'unlisted' });
  });

  it('marks an update as soon as a newer index is opened', async () => {
    await installKiro(h);
    h.registry.snapshot = {
      entries: [kiroEntry('3.11.0', 'b')],
      fetchedAt: new Date(Date.now() + 1000),
      stale: false,
    };

    await h.installs.registryAgents();

    expect((await h.installs.installedAgents())[0]?.updateAvailable).toBe('3.11.0');
  });
});
