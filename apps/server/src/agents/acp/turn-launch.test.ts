import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAgentUser } from '../../hosted/agent-user.ts';
import { checkoutLayoutUnder, treeOf, useHostedCheckouts } from '../../hosted/checkout/layout.ts';
import { useRunSandbox, type RunSpawn } from '../../hosted/sandbox/run-sandbox.ts';
import { ProviderError, type ProviderTurn } from '../../providers/provider.ts';
import { memorySecretStore } from '../../setup/secrets.ts';
import { agentDefinitions } from './agents.ts';
import { changedParts } from './connection-key.ts';
import { discardScratch, planLaunch, spawnConnection } from './turn-launch.ts';

let dir: string;
let savedTmp: string | undefined;
let savedRules: string | undefined;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'spark-turn-launch-'));
  savedTmp = process.env.TMPDIR;
  savedRules = process.env.SPARK_RULES_FILE;
  process.env.TMPDIR = dir;
  process.env.SPARK_RULES_FILE = join(dir, 'settings.json');
});

afterEach(async () => {
  if (savedTmp === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = savedTmp;
  if (savedRules === undefined) delete process.env.SPARK_RULES_FILE;
  else process.env.SPARK_RULES_FILE = savedRules;
  await rm(dir, { recursive: true, force: true });
});

const options = { definition: agentDefinitions.claude, launch: { command: 'x', args: [] } };

function turn(extra: Partial<ProviderTurn> = {}): ProviderTurn {
  return {
    prompt: 'hi',
    history: [],
    settings: { method: 'cli', model: null, modelLabel: null, effort: null },
    signal: new AbortController().signal,
    ...extra,
  } as unknown as ProviderTurn;
}

const scratchFolders = async () =>
  (await readdir(dir)).filter((name) => name.startsWith('spark-outpost-run-'));

describe.skipIf(process.platform === 'win32')('planning a launch', () => {
  it('works in a scratch folder when the turn has no session folder', async () => {
    const plan = await planLaunch(options, turn(), false);
    expect(plan.scratch).not.toBeNull();
    expect(plan.workspace.home).toBe(plan.scratch);
    expect(plan.workspace.cwd).toBe(plan.scratch);
    expect(await scratchFolders()).toHaveLength(1);
    await discardScratch(plan);
    expect(await scratchFolders()).toEqual([]);
  });

  it('makes the session folder and no scratch folder when the turn has one', async () => {
    const workdir = join(dir, 'sessions', 'chat');
    const session = { workdir } as NonNullable<ProviderTurn['session']>;
    const plan = await planLaunch(options, turn({ session }), false);
    expect(plan.scratch).toBeNull();
    expect(plan.workspace.home).toBe(workdir);
    expect(await readdir(join(dir, 'sessions'))).toEqual(['chat']);
    expect(await scratchFolders()).toEqual([]);
  });

  it('fails as before when the project folder is gone and leaves no scratch folder behind', async () => {
    const missing = join(dir, 'no-such-project');
    const failed = planLaunch(options, turn({ projectRoots: [missing] }), false);
    await expect(failed).rejects.toBeInstanceOf(ProviderError);
    await expect(failed).rejects.toThrow(`can't open the project folder ${missing}`);
    expect(await scratchFolders()).toEqual([]);
  });

  it('reopens a hosted session after the provider key changes, never carrying the key', async () => {
    const workdir = join(dir, 'hosted-chat');
    const session = { workdir } as NonNullable<ProviderTurn['session']>;
    const secrets = memorySecretStore({
      'hosted:claude': 'sk-ant-api03-first',
      'hosted:claude:key-id': 'revision-1',
    });
    const hosted = { ...options, secrets };
    useAgentUser({ name: 'spark-agent', home: dir });
    try {
      const first = await planLaunch(hosted, turn({ session }), false);
      const same = await planLaunch(hosted, turn({ session }), false);
      expect(changedParts(first.key, same.key)).toEqual([]);
      await secrets.set('hosted:claude', 'sk-ant-api03-second');
      await secrets.set('hosted:claude:key-id', 'revision-2');
      const replaced = await planLaunch(hosted, turn({ session }), false);
      expect(changedParts(first.key, replaced.key)).toEqual(['credential']);
      expect(JSON.stringify(replaced.key)).not.toMatch(/sk-ant-api03|revision-2/);
    } finally {
      useAgentUser(null);
    }
  });

  it('starts the agent in the sandbox under the run of the checkout it works in', async () => {
    const layout = checkoutLayoutUnder(join(dir, 'work'));
    const started: { runKey: string | null; request: RunSpawn }[] = [];
    useHostedCheckouts(layout);
    useRunSandbox({
      spawn(runKey, request) {
        started.push({ runKey, request });
        throw new Error('recorded');
      },
    });
    try {
      for (const cwd of [treeOf(layout, 'run-7'), join(dir, 'chat-folder')]) {
        const plan = await planLaunch(options, turn(), false);
        const inTree = { ...plan, workspace: { ...plan.workspace, cwd } };
        await expect(spawnConnection(options, turn(), inTree, null, false)).rejects.toThrow(
          'recorded',
        );
      }
    } finally {
      useRunSandbox(null);
      useHostedCheckouts(null);
    }
    expect(started.map((entry) => [entry.runKey, entry.request.cwd])).toEqual([
      ['run-7', treeOf(layout, 'run-7')],
      [null, join(dir, 'chat-folder')],
    ]);
    expect(await scratchFolders()).toEqual([]);
  });
});
