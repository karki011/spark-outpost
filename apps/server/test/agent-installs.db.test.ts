import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { InstallPlan } from '../src/custom-agents/install/plan-schema.ts';
import { loadRegistryCache, saveRegistryCache } from '../src/persistence/acp-registry-cache.ts';
import {
  advanceAgentInstall,
  cancelAgentInstall,
  createAgentInstall,
  dismissAgentInstall,
  failAgentInstall,
  getAgentInstall,
  interruptAgentInstalls,
  listAgentInstalls,
  saveInstallProgress,
} from '../src/persistence/agent-installs.ts';
import { deleteCustomAgent, listCustomAgents } from '../src/persistence/custom-agents.ts';
import {
  activeInstallIds,
  commitAgentInstall,
  customAgentIcon,
  listRegistryAgents,
  listVersionPins,
  referencedInstallFolders,
  registryAgentRunsActive,
  saveUpdateCheck,
} from '../src/persistence/registry-agents.ts';
import { downloadPlan, installCommit, packagePlan } from './agent-install-support.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

const start = (plan: InstallPlan = downloadPlan(), agentId: string | null = null) =>
  createAgentInstall(t.db, t.workspaceId, {
    kind: agentId ? 'update' : 'install',
    plan,
    agentId,
    icon: agentId ? null : Buffer.from('png'),
  });

async function toTesting(id: string, folder = '/agents/kiro/3.10.2') {
  await advanceAgentInstall(t.db, id, 'downloading');
  await advanceAgentInstall(t.db, id, 'checking');
  await advanceAgentInstall(t.db, id, 'unpacking', folder);
  return advanceAgentInstall(t.db, id, 'testing');
}

async function installed() {
  const { stored } = await start();
  await toTesting(stored.install.id);
  return (await commitAgentInstall(t.db, stored.install.id, installCommit()))!;
}

const checked = (
  agentId: string,
  updateAvailable: string,
  checkedAt = new Date(),
  installedVersion = '3.10.2',
) =>
  saveUpdateCheck(t.db, t.workspaceId, agentId, {
    installedVersion,
    updateAvailable,
    updateNote: null,
    checkedAt,
  });

async function updateTo(agentId: string, version: string, during?: () => Promise<void>) {
  const plan = downloadPlan({ version, sha256: 'c'.repeat(64) });
  const { id } = (await start(plan, agentId)).stored.install;
  await toTesting(id, `/agents/kiro/${version}`);
  await during?.();
  return commitAgentInstall(t.db, id, installCommit());
}

const stateOf = async (id: string) =>
  (await getAgentInstall(t.db, t.workspaceId, id))?.install.state;

describe('agent installs', () => {
  it('gives duplicate and simultaneous requests the one running install', async () => {
    const results = await Promise.all([start(), start(), start()]);

    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(new Set(results.map((result) => result.stored.install.id)).size).toBe(1);
    expect((await start(packagePlan())).created).toBe(true);
  });

  it('moves only forward, one step at a time', async () => {
    const { id } = (await start()).stored.install;

    expect(await advanceAgentInstall(t.db, id, 'unpacking')).toBeNull();
    expect((await advanceAgentInstall(t.db, id, 'downloading'))?.install.state).toBe('downloading');
    expect(await advanceAgentInstall(t.db, id, 'testing')).toBeNull();
    expect(await saveInstallProgress(t.db, id, 10, 100)).toBe(true);
    expect(await advanceAgentInstall(t.db, id, 'downloading')).toBeNull();
    await advanceAgentInstall(t.db, id, 'checking');
    expect(await saveInstallProgress(t.db, id, 20, 100)).toBe(false);
    expect((await getAgentInstall(t.db, t.workspaceId, id))?.install).toMatchObject({
      state: 'checking',
      receivedBytes: 10,
      totalBytes: 100,
    });
  });

  it('saves nothing when a cancel wins, and keeps the agent when the install does', async () => {
    const first = (await start()).stored.install.id;
    await toTesting(first);
    await cancelAgentInstall(t.db, t.workspaceId, first);

    expect(await commitAgentInstall(t.db, first, installCommit())).toBeNull();
    expect(await listCustomAgents(t.db, t.workspaceId)).toEqual([]);

    const second = (await start()).stored.install.id;
    await toTesting(second);
    const agent = await commitAgentInstall(t.db, second, installCommit());
    const late = await cancelAgentInstall(t.db, t.workspaceId, second);

    expect(late?.install).toMatchObject({ state: 'done', agentId: agent?.id });
  });

  it('commits the agent, its pin, icon and defaults together', async () => {
    const agent = await installed();

    expect(agent).toMatchObject({
      name: 'Kiro',
      source: 'registry',
      registryId: 'kiro',
      version: '3.10.2',
      sha256: 'a'.repeat(64),
      installFolder: '/agents/kiro/3.10.2',
      defaults: { model: 'small' },
    });
    expect(await customAgentIcon(t.db, t.workspaceId, agent.id)).toEqual(Buffer.from('png'));
    expect(await listVersionPins(t.db, t.workspaceId)).toEqual([
      {
        registryId: 'kiro',
        version: '3.10.2',
        platform: 'darwin-aarch64',
        sha256: 'a'.repeat(64),
      },
    ]);
    const [saved] = await listRegistryAgents(t.db, t.workspaceId);
    expect(saved).toMatchObject({ plan: downloadPlan(), agent: { id: agent.id } });
    expect(saved?.checkedAt).not.toBeNull();
  });

  it('commits a package without a pin or a folder', async () => {
    const { id } = (await start(packagePlan())).stored.install;
    await advanceAgentInstall(t.db, id, 'testing');

    const agent = await commitAgentInstall(
      t.db,
      id,
      installCommit({ command: 'npx', args: ['-y', 'cline@3.0.77'], installFolder: null }),
    );

    expect(agent).toMatchObject({ command: 'npx', sha256: null, installFolder: null });
    expect(await listVersionPins(t.db, t.workspaceId)).toEqual([]);
  });

  it('leaves the old version in place until an update commits', async () => {
    const agent = await installed();
    await checked(agent.id, '3.11.0');
    const next = downloadPlan({ version: '3.11.0', sha256: 'b'.repeat(64) });
    const failed = (await start(next, agent.id)).stored.install.id;
    await toTesting(failed, '/agents/kiro/3.11.0');
    await failAgentInstall(t.db, failed, {
      step: 'testing',
      reason: 'test_failed',
      message: 'It did not start.',
    });

    const [before] = await listCustomAgents(t.db, t.workspaceId);
    expect(before).toMatchObject({ version: '3.10.2', updateAvailable: '3.11.0' });

    const retry = (await start(next, agent.id)).stored.install.id;
    await toTesting(retry, '/agents/kiro/3.11.0');
    const after = await commitAgentInstall(
      t.db,
      retry,
      installCommit({
        command: '/agents/kiro/3.11.0/kiro-cli',
        installFolder: '/agents/kiro/3.11.0',
        defaults: null,
      }),
    );

    expect(after).toMatchObject({
      id: agent.id,
      version: '3.11.0',
      command: '/agents/kiro/3.11.0/kiro-cli',
      updateAvailable: null,
      defaults: { model: 'small' },
    });
    expect(await customAgentIcon(t.db, t.workspaceId, agent.id)).toEqual(Buffer.from('png'));
  });

  it('forgets an older offer after an update, but not one found while it ran', async () => {
    const agent = await installed();
    await checked(agent.id, '3.11.0', new Date(Date.now() - 60_000));
    expect((await updateTo(agent.id, '3.12.0'))?.updateAvailable).toBeNull();

    const later = new Date(Date.now() + 60_000);
    const updated = await updateTo(agent.id, '3.13.0', () =>
      checked(agent.id, '3.14.0', later, '3.12.0'),
    );
    expect(updated?.updateAvailable).toBe('3.14.0');
  });

  it('does not bring back an earlier failure when a later install is removed', async () => {
    const failed = (await start()).stored.install.id;
    const failure = { step: 'starting', reason: 'offline', message: 'No connection.' } as const;
    await failAgentInstall(t.db, failed, failure);
    const agent = await installed();

    await deleteCustomAgent(t.db, t.workspaceId, agent.id);

    expect(await listAgentInstalls(t.db, t.workspaceId)).toEqual([]);
  });

  it('drops a running update when its agent is removed', async () => {
    const agent = await installed();
    const plan = downloadPlan({ version: '3.11.0', sha256: 'b'.repeat(64) });
    const { id } = (await start(plan, agent.id)).stored.install;
    await toTesting(id, '/agents/kiro/3.11.0');

    await deleteCustomAgent(t.db, t.workspaceId, agent.id);

    expect(await commitAgentInstall(t.db, id, installCommit())).toBeNull();
    expect(await listCustomAgents(t.db, t.workspaceId)).toEqual([]);
    expect(await referencedInstallFolders(t.db)).toEqual(new Set());
    expect(await listVersionPins(t.db, t.workspaceId)).toHaveLength(1);
  });

  it('fails what a restart interrupted, at the step it reached, and frees the agent', async () => {
    const { id } = (await start()).stored.install;
    await advanceAgentInstall(t.db, id, 'downloading');

    expect(await interruptAgentInstalls(t.db, t.workspaceId, 'Spark closed.')).toBe(1);

    expect((await getAgentInstall(t.db, t.workspaceId, id))?.install).toMatchObject({
      state: 'failed',
      failure: { step: 'downloading', reason: 'interrupted', message: 'Spark closed.' },
    });
    expect((await start()).created).toBe(true);
  });

  it('lists the newest install of each agent and dismisses only finished ones', async () => {
    const first = (await start()).stored.install.id;
    await cancelAgentInstall(t.db, t.workspaceId, first);
    const second = (await start()).stored.install.id;

    expect((await listAgentInstalls(t.db, t.workspaceId)).map(({ id }) => id)).toEqual([second]);
    expect(await dismissAgentInstall(t.db, t.workspaceId, second)).toBe(false);
    expect(await stateOf(second)).toBe('starting');
    await cancelAgentInstall(t.db, t.workspaceId, second);
    expect(await dismissAgentInstall(t.db, t.workspaceId, second)).toBe(true);
    expect(await listAgentInstalls(t.db, t.workspaceId)).toEqual([]);
  });

  it('keeps folders of saved agents and running installs referenced', async () => {
    await installed();
    const plan = downloadPlan({ registryId: 'goose', name: 'goose' });
    const { id } = (await start(plan)).stored.install;
    await toTesting(id, '/agents/goose/3.10.2');

    expect(await referencedInstallFolders(t.db)).toEqual(
      new Set(['/agents/kiro/3.10.2', '/agents/goose/3.10.2']),
    );
    expect(await activeInstallIds(t.db)).toEqual(new Set([id]));
    await cancelAgentInstall(t.db, t.workspaceId, id);
    expect(await activeInstallIds(t.db)).toEqual(new Set());
    expect(await referencedInstallFolders(t.db)).toEqual(new Set(['/agents/kiro/3.10.2']));
  });

  it('ignores an update check for a version that is no longer installed', async () => {
    const agent = await installed();

    await checked(agent.id, '3.10.2', new Date(), '3.9.0');

    expect((await listCustomAgents(t.db, t.workspaceId))[0]?.updateAvailable).toBeNull();
  });

  it('sees running chats of an agent, and of a removed one', async () => {
    const agent = await installed();
    const { runId } = await startChat(t, 'Hi');
    await t.db.query(`UPDATE runs SET provider = 'acp', acp_agent_id = $2 WHERE id = $1`, [
      runId,
      agent.id,
    ]);

    expect(await registryAgentRunsActive(t.db, 'kiro')).toBe(true);
    expect(await registryAgentRunsActive(t.db, 'goose')).toBe(false);
    await deleteCustomAgent(t.db, t.workspaceId, agent.id);
    expect(await registryAgentRunsActive(t.db, 'kiro')).toBe(true);
    await t.db.query(`UPDATE runs SET status = 'cancelled' WHERE id = $1`, [runId]);
    expect(await registryAgentRunsActive(t.db, 'kiro')).toBe(false);
  });
});

describe('registry cache', () => {
  it('keeps the newest index for an address', async () => {
    const url = 'https://registry.example.test/registry.json';
    expect(await loadRegistryCache(t.db, url)).toBeNull();
    await saveRegistryCache(t.db, url, { body: { agents: [1] }, fetchedAt: new Date(1000) });
    await saveRegistryCache(t.db, url, { body: { agents: [2] }, fetchedAt: new Date(2000) });

    expect(await loadRegistryCache(t.db, url)).toEqual({
      body: { agents: [2] },
      fetchedAt: new Date(2000),
    });
  });
});
