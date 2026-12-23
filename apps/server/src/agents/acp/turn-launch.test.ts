import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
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
    await expect(failed).rejects.toThrow(`can't open the camp folder ${missing}`);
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

  it('keeps a changed chat prompt out of the key only for agents that are told in a note', async () => {
    const workdir = join(dir, 'told-chat');
    const session = { workdir } as NonNullable<ProviderTurn['session']>;
    const spark = (chatPrompt: string) => ({
      displayName: 'Sam',
      personality: 'facts' as const,
      agentInstructions: '',
      chatPrompt,
    });
    const changed = async (id: 'claude' | 'codex' | 'acp') => {
      const agent = { ...options, definition: agentDefinitions[id] };
      const before = await planLaunch(agent, turn({ session, spark: spark('main') }), false);
      const after = await planLaunch(agent, turn({ session, spark: spark('feature') }), false);
      return changedParts(before.key, after.key);
    };
    expect(await changed('claude')).toEqual([]);
    expect(await changed('codex')).toEqual([]);
    expect(await changed('acp')).toEqual(['instructions']);
  });

  it('restarts Claude for a change of access even when the chat prompt changes with it', async () => {
    const project = join(dir, 'project');
    const linked = join(dir, 'linked');
    await Promise.all([mkdir(project), mkdir(linked)]);
    const approvals = { review: async () => ({ outcome: 'cancelled', note: '' }) };
    const base = {
      session: { workdir: join(dir, 'chat') },
      projectRoots: [project],
      mode: 'do',
      approvals,
      changesProject: true,
      publishes: true,
    } as unknown as Partial<ProviderTurn>;
    const prefs = { displayName: 'Sam', personality: 'facts' as const, agentInstructions: '' };
    const keyOf = async (extra: Partial<ProviderTurn>, chatPrompt = 'after') =>
      (
        await planLaunch(
          options,
          turn({ ...base, spark: { ...prefs, chatPrompt }, ...extra }),
          false,
        )
      ).key;
    const before = await keyOf({}, 'before');
    expect(changedParts(before, await keyOf({}))).toEqual([]);
    expect(changedParts(before, await keyOf({ projectRoots: [project, linked] }))).toEqual([
      'roots',
    ]);
    expect(changedParts(before, await keyOf({ mode: 'ask' }))).toEqual(['files']);
    expect(changedParts(before, await keyOf({ publishes: false }))).toEqual(['cannotPush']);
    const live = { live: { conversationId: 'chat' } } as Partial<ProviderTurn>;
    const mayPush = await keyOf(live);
    expect(changedParts(mayPush, await keyOf({ ...live, publishes: false }))).toEqual([]);
    useAgentUser({ name: 'spark-agent', home: dir });
    try {
      const hosted = await keyOf(live);
      expect(changedParts(hosted, await keyOf({ ...live, publishes: false }))).toEqual([
        'cannotPush',
      ]);
    } finally {
      useAgentUser(null);
    }
    expect(changedParts(before, await keyOf({ planning: true }))).toEqual(['session']);
  });

  it('restarts Claude when the git folder of a camp folder moves outside it, not for a branch', async () => {
    const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args]);
    const elsewhere = join(dir, 'elsewhere');
    const project = join(dir, 'project');
    await Promise.all([mkdir(elsewhere), mkdir(project)]);
    git(project, 'init', '-q');
    git(elsewhere, 'init', '-q');
    const author = ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.com'];
    git(elsewhere, ...author, 'commit', '-q', '--allow-empty', '-m', 'first');
    const base = {
      session: { workdir: join(dir, 'chat') },
      projectRoots: [project],
      mode: 'do',
      approvals: { review: async () => ({ outcome: 'cancelled', note: '' }) },
      changesProject: true,
      publishes: true,
    } as unknown as Partial<ProviderTurn>;
    const keyNow = async () => (await planLaunch(options, turn(base), false)).key;

    const before = await keyNow();
    await rm(project, { recursive: true });
    git(elsewhere, 'worktree', 'add', '-q', '-b', 'moved', project);
    const moved = await keyNow();
    git(project, 'checkout', '-q', '-b', 'feature');

    expect(changedParts(before, moved)).toEqual(['gitControl']);
    expect(changedParts(moved, await keyNow())).toEqual([]);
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
