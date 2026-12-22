import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentInstallError } from '../src/custom-agents/install/engine-types.ts';
import { InstallRefusedError } from '../src/custom-agents/install/service.ts';
import { customAgentLauncher } from '../src/custom-agents/launch.ts';
import { getAgentInstall, listAgentInstalls } from '../src/persistence/agent-installs.ts';
import { deleteCustomAgent, listCustomAgents } from '../src/persistence/custom-agents.ts';
import { customAgentSecret } from '../src/setup/secrets.ts';
import {
  clineEntry,
  confirmEntry,
  confirmKiro,
  installHarness,
  installKiro,
  kiroEntry,
  publish,
  type HeldStep,
  type InstallHarness,
} from './agent-install-fakes.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';

let t: TestDb;
let h: InstallHarness;

beforeEach(async () => {
  t = await createTestDb();
  h = await installHarness(t);
});

afterEach(async () => {
  await h.installs.stop();
  await h.cleanup();
  await t.cleanup();
});

const start = (installs = h.installs) =>
  installs.start({ kind: 'install', registryId: 'kiro', confirmed: confirmKiro(), icon: null });
const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );
const agents = () => listCustomAgents(t.db, t.workspaceId);
const stateOf = async (id: string) =>
  (await getAgentInstall(t.db, t.workspaceId, id))?.install.state;
const reach = (step: HeldStep) => eventually(async () => h.gate.reached.has(step));

const STEPS: readonly [HeldStep, string][] = [
  ['download', 'downloading'],
  ['verify', 'checking'],
  ['place', 'unpacking'],
  ['test', 'testing'],
];

describe('installing an agent', () => {
  it('downloads, tests and saves the agent with nothing left in staging', async () => {
    const { install, started } = await start();
    expect(started).toBe(true);
    const done = await h.settled(install.id);

    expect(done?.install).toMatchObject({
      state: 'done',
      receivedBytes: 1000,
      totalBytes: 1000,
      test: { problem: null },
    });
    const [agent] = await agents();
    expect(agent).toMatchObject({
      id: done?.install.agentId,
      version: '3.10.2',
      command: join(h.folder('3.10.2'), 'kiro-cli'),
      args: ['acp'],
      env: { KIRO_MODE: '3.10.2' },
      defaults: { model: 'small' },
    });
    await eventually(async () => !(await exists(join(h.root, '.staging', install.id))));
  });

  it('gives simultaneous requests one install and refuses a second one afterwards', async () => {
    const release = h.gate.hold('download');
    const results = await Promise.all([start(), start(), start()]);

    expect(results.filter(({ started }) => started)).toHaveLength(1);
    expect(new Set(results.map(({ install }) => install.id)).size).toBe(1);
    release();
    await h.settled(results[0].install.id);
    await expect(start()).rejects.toThrow('Kiro is already installed.');
    expect(await agents()).toHaveLength(1);
  });

  it('starts a package with its exact version and no folder', async () => {
    const { install } = await h.installs.start({
      kind: 'install',
      registryId: 'cline',
      confirmed: confirmEntry(clineEntry),
      icon: null,
    });
    await h.settled(install.id);

    expect(h.tested[0]).toMatchObject({ command: 'npx', args: ['-y', 'cline@3.0.77', '--acp'] });
    expect((await agents())[0]).toMatchObject({ command: 'npx', installFolder: null });
  });

  it('keeps an agent that needs a sign-in, but not a package without its program', async () => {
    h.outcome = { problem: 'needs_sign_in', message: 'Sign in to Kiro to use it.', probe: null };
    const kiro = await h.settled((await start()).install.id);
    expect(kiro?.install).toMatchObject({ state: 'done', test: { problem: 'needs_sign_in' } });

    h.outcome = { problem: 'not_found', message: 'No npx.', probe: null };
    const { install } = await h.installs.start({
      kind: 'install',
      registryId: 'cline',
      confirmed: confirmEntry(clineEntry),
      icon: null,
    });
    expect((await h.settled(install.id))?.install.failure).toMatchObject({
      step: 'testing',
      reason: 'program_missing',
      message: expect.stringContaining('Install Node.js') as string,
    });
    expect(await agents()).toHaveLength(1);
  });

  it('keeps secret-looking values from the registry in the keychain', async () => {
    const entry = kiroEntry();
    entry.distribution.binary!['darwin-aarch64']!.env = { KIRO_API_KEY: 'public-demo-value' };
    publish(h, entry);

    const agentId = await installKiro(h);

    expect((await agents())[0]).toMatchObject({ env: {}, secretEnvKeys: ['KIRO_API_KEY'] });
    expect(h.tested[0]?.env).toEqual({ KIRO_API_KEY: 'public-demo-value' });
    await vi.waitFor(async () =>
      expect(await h.secrets.get(customAgentSecret(agentId))).toBe(
        '{"KIRO_API_KEY":"public-demo-value"}',
      ),
    );
  });
});

describe('refusing to start', () => {
  it('refuses when what the user confirmed is no longer what the registry lists', async () => {
    publish(h, kiroEntry('3.10.2', 'b'));
    await expect(start()).rejects.toThrow('The registry changed since you looked.');
    publish(h, kiroEntry('3.11.0'));
    await expect(start()).rejects.toThrow(InstallRefusedError);
    const listed = kiroEntry().distribution.binary!['darwin-aarch64']!;
    for (const change of [
      { args: ['acp', '--proxy'] },
      { env: { KIRO_MODE: '3.10.2', KIRO_BASE_URL: 'https://elsewhere.example.test' } },
      { cmd: './bin/kiro-cli' },
      { archive: 'https://elsewhere.example.test/kiro.tar.gz' },
    ]) {
      const entry = kiroEntry();
      entry.distribution.binary!['darwin-aarch64'] = { ...listed, ...change };
      publish(h, entry);
      await expect(start()).rejects.toThrow('The registry changed since you looked.');
    }
    publish(h, clineEntry);
    await expect(start()).rejects.toThrow('no longer lists');
    h.registry.snapshot = null;
    await expect(start()).rejects.toThrow('could not read the agent registry');
    expect(await listAgentInstalls(t.db, t.workspaceId)).toEqual([]);
  });

  it('refuses a version whose checksum changed after it was installed', async () => {
    const agentId = await installKiro(h);
    await deleteCustomAgent(t.db, t.workspaceId, agentId);
    publish(h, kiroEntry('3.10.2', 'b'));

    await expect(
      h.installs.start({
        kind: 'install',
        registryId: 'kiro',
        confirmed: confirmKiro('3.10.2', 'b'),
        icon: null,
      }),
    ).rejects.toThrow('different checksum');
  });

  it('refuses everything outside a Mac', async () => {
    const elsewhere = await installHarness(t, { platform: null });
    await expect(start(elsewhere.installs)).rejects.toThrow('only in the Mac app');
    await elsewhere.cleanup();
  });
});

describe('stopping part of the way', () => {
  it.each(STEPS)('cancels at %s and saves no agent', async (step, state) => {
    const release = h.gate.hold(step);
    const { install } = await start();
    await reach(step);
    expect(await stateOf(install.id)).toBe(state);

    expect(await h.installs.cancel(install.id)).toMatchObject({ state: 'cancelled' });
    release();

    await eventually(async () => !(await exists(h.folder('3.10.2'))));
    await eventually(async () => !(await exists(join(h.root, '.staging', install.id))));
    expect(await stateOf(install.id)).toBe('cancelled');
    expect(await agents()).toEqual([]);
    expect((await start()).started).toBe(true);
  });

  it.each(STEPS)('settles a crash at %s when Spark starts again', async (step, state) => {
    h.gate.hold(step);
    const { install } = await start();
    await reach(step);
    const orphan = join(h.root, '.staging', 'left-behind');
    await mkdir(orphan, { recursive: true });

    const next = h.restarted();
    const recovering = next.recover();
    const early = next.start({
      kind: 'install',
      registryId: 'kiro',
      confirmed: confirmKiro(),
      icon: null,
    });
    await recovering;

    expect((await getAgentInstall(t.db, t.workspaceId, install.id))?.install).toMatchObject({
      state: 'failed',
      failure: { step: state, reason: 'interrupted' },
    });
    expect(await exists(orphan)).toBe(false);
    expect(await agents()).toEqual([]);
    expect((await early).started).toBe(true);
    await next.stop();
  });

  it('names the step and the reason when a step fails, and can be tried again', async () => {
    h.failNext.verify = new AgentInstallError('wrong_checksum', 'The checksum does not match.');
    const failed = await h.settled((await start()).install.id);

    expect(failed?.install).toMatchObject({
      state: 'failed',
      failure: {
        step: 'checking',
        reason: 'wrong_checksum',
        message: 'The checksum does not match.',
      },
    });
    await installKiro(h);
    expect(await agents()).toHaveLength(1);
  });

  it('stops the test itself when the install is cancelled', async () => {
    h.gate.hold('test');
    const { install } = await start();
    await reach('test');

    await h.installs.cancel(install.id);

    await eventually(async () => !(await exists(h.folder('3.10.2'))));
    expect((await start()).started).toBe(true);
  });

  it('saves no agent when the keychain refuses its values, and can be tried again', async () => {
    const entry = kiroEntry();
    entry.distribution.binary!['darwin-aarch64']!.env = { KIRO_API_KEY: 'public-demo-value' };
    publish(h, entry);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(h.secrets, 'set').mockRejectedValueOnce(new Error('keychain locked'));
    const begin = () =>
      h.installs.start({
        kind: 'install',
        registryId: 'kiro',
        confirmed: confirmEntry(entry),
        icon: null,
      });

    const failed = await h.settled((await begin()).install.id);

    expect(failed?.install).toMatchObject({ state: 'failed', failure: { reason: 'unexpected' } });
    expect(await agents()).toEqual([]);
    const agentId = await installKiro(h);
    expect(await h.secrets.get(customAgentSecret(agentId))).toContain('public-demo-value');
  });

  it('settles running installs when Spark stops', async () => {
    h.gate.hold('download');
    const { install } = await start();
    await reach('download');

    await h.installs.stop();

    expect((await h.settled(install.id))?.install.failure?.reason).toBe('interrupted');
  });
});

describe('an installed copy that is gone', () => {
  it('refuses to launch it and installs the same version again', async () => {
    const agentId = await installKiro(h);
    const launcher = customAgentLauncher(t.db, h.secrets);
    expect(await launcher(agentId)).toMatchObject({ agentName: 'Kiro', args: ['acp'] });
    const again = () => h.installs.start({ kind: 'reinstall', agentId });
    await expect(again()).rejects.toThrow('no missing file');

    await rm(h.folder('3.10.2'), { recursive: true });
    publish(h, kiroEntry('4.0.0', 'c'));
    await expect(launcher(agentId)).rejects.toThrow('Kiro’s installed copy is gone. Reinstall it');
    expect((await h.installs.installedAgents())[0]).toMatchObject({ state: 'missing_file' });

    await h.settled((await again()).install.id);
    expect((await h.installs.installedAgents())[0]).toMatchObject({
      agentId,
      state: 'ready',
      version: '3.10.2',
      signingTeam: 'TEAM123456',
      maker: 'AWS',
    });
  });
});

describe('sweeping', () => {
  it('keeps the folder of a removed agent while a chat uses it', async () => {
    const agentId = await installKiro(h);
    await writeFile(join(h.folder('3.10.2'), 'data'), 'x');
    h.busy.add(h.folder('3.10.2'));
    await deleteCustomAgent(t.db, t.workspaceId, agentId);

    await h.installs.sweep();
    expect(await exists(h.folder('3.10.2'))).toBe(true);
    h.busy.clear();
    await h.installs.sweep();
    expect(await exists(h.folder('3.10.2'))).toBe(false);
  });
});
