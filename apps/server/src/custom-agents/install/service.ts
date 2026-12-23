import { homedir } from 'node:os';
import {
  agentInstallActive,
  agentRefusalWords,
  sameAgentVersion,
  type AgentInstall,
  type AgentInstallPreview,
  type ConfirmedAgent,
  type InstalledAgent,
  type RegistryAgentList,
} from '@spark-outpost/contracts';
import {
  cancelAgentInstall,
  createAgentInstall,
  interruptAgentInstalls,
  listAgentInstalls,
  type NewAgentInstall,
  type StoredInstall,
} from '../../persistence/agent-installs.ts';
import type { Db } from '../../persistence/db.ts';
import {
  activeInstallIds,
  listRegistryAgents,
  listVersionPins,
  referencedInstallFolders,
  type RegistryInstalledAgent,
} from '../../persistence/registry-agents.ts';
import { acpV2Enabled } from '../../persistence/acp-v2-settings.ts';
import type { RunCommand } from '../../setup/command.ts';
import { loginShellEnv, loginShellPath } from '../../setup/login-path.ts';
import type { SecretStore } from '../../setup/secrets.ts';
import type { AcpRegistry } from '../registry.ts';
import {
  installPreview,
  installedAgentState,
  installedAgents,
  registryAgentList,
} from '../registry-list.ts';
import { testCustomAgent } from '../test-agent.ts';
import { confirmDigest } from './confirm-digest.ts';
import { decideInstall, isBuiltInAgent, macPlatform } from './decide.ts';
import { createInstallEngine } from './engine.ts';
import type {
  DecideInstall,
  InstallEngine,
  MacPlatform,
  PackageProgram,
  PlanContext,
  SweepInput,
} from './engine-types.ts';
import { folderUse, listProcesses } from './folder-use.ts';
import { installPrograms } from './install-programs.ts';
import { runAgentInstall, type TestInstalledAgent } from './runner.ts';
import { checkAgentUpdates, saveUpdates } from './update-check.ts';

export type StartInstall =
  | { kind: 'install'; registryId: string; confirmed: ConfirmedAgent; icon: Buffer | null }
  | { kind: 'update'; agentId: string; confirmed: ConfirmedAgent }
  | { kind: 'reinstall'; agentId: string };

export interface AgentInstalls {
  recover(): Promise<void>;
  start(input: StartInstall): Promise<{ install: AgentInstall; started: boolean }>;
  preview(registryId: string): Promise<AgentInstallPreview | null>;
  cancel(id: string): Promise<AgentInstall | null>;
  sweep(): Promise<void>;
  checkUpdates(): Promise<void>;
  stop(): Promise<void>;
  registryAgents(options?: { retry?: boolean }): Promise<RegistryAgentList>;
  installedAgents(): Promise<InstalledAgent[]>;
}

export interface AgentInstallDeps {
  db: Db;
  workspaceId: string;
  secrets: SecretStore;
  registry: Pick<AcpRegistry, 'snapshot'>;
  engine: InstallEngine;
  platform: MacPlatform | null;
  programs: () => Promise<ReadonlySet<PackageProgram>>;
  test: TestInstalledAgent;
  inUse: SweepInput['inUse'];
  decide?: DecideInstall;
  now?: () => Date;
  home?: string;
}

export class InstallRefusedError extends Error {}

const INTERRUPTED = 'Spark closed before this finished. Try again.';
const NO_REGISTRY =
  'Spark could not read the agent registry. Check your connection, then try again.';
const NOT_LISTED = 'The registry no longer lists this agent.';
const NOT_FROM_REGISTRY = 'Spark did not install this agent from the registry.';
const CHANGED = 'The registry changed since you looked. Check the details again.';
const STOP_WAIT_MS = 2000;
const SIZE_TIMEOUT_MS = 10_000;

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms).unref());
}

export function createAgentInstalls(deps: AgentInstallDeps): AgentInstalls {
  const { db, workspaceId, engine, registry } = deps;
  const decide = deps.decide ?? decideInstall;
  const now = deps.now ?? (() => new Date());
  const jobs = new Map<string, { controller: AbortController; done: Promise<void> }>();
  let recovered: Promise<unknown> = Promise.resolve();
  let swept: Promise<unknown> = Promise.resolve();

  const context = async (): Promise<PlanContext> => {
    const [programs, pins] = await Promise.all([deps.programs(), listVersionPins(db, workspaceId)]);
    return { platform: deps.platform, programs, pins };
  };

  const savedAgent = async (
    matches: (saved: RegistryInstalledAgent) => boolean,
  ): Promise<RegistryInstalledAgent | null> =>
    (await listRegistryAgents(db, workspaceId)).find(matches) ?? null;

  const entryOf = async (registryId: string) => {
    const snapshot = await registry.snapshot();
    if (!snapshot) throw new InstallRefusedError(NO_REGISTRY);
    if (isBuiltInAgent(registryId)) return null;
    return snapshot.entries.find(({ id }) => id === registryId) ?? null;
  };

  const confirmedPlan = async (registryId: string, { confirm }: ConfirmedAgent) => {
    const entry = await entryOf(registryId);
    if (!entry) throw new InstallRefusedError(NOT_LISTED);
    const decision = decide(entry, await context());
    if (!decision.ok) {
      throw new InstallRefusedError(agentRefusalWords(decision.refusal.code).detail);
    }
    if (confirmDigest(decision.plan, entry) !== confirm) throw new InstallRefusedError(CHANGED);
    return decision.plan;
  };

  const sweepOnce = async () => {
    try {
      await engine.sweep({
        references: async () => ({
          installIds: await activeInstallIds(db),
          folders: await referencedInstallFolders(db),
        }),
        inUse: deps.inUse,
      });
    } catch (error) {
      console.error('Could not tidy the installed agents folder', error);
    }
  };

  const sweep = async () => {
    const sweeping = sweepOnce();
    swept = Promise.all([swept, sweeping]);
    await sweeping;
  };

  const placesAfterSweep: InstallEngine = {
    ...engine,
    async place(job) {
      await swept;
      return engine.place(job);
    },
  };

  const run = (stored: StoredInstall) => {
    const { id } = stored.install;
    const controller = new AbortController();
    const done = runAgentInstall({ ...deps, engine: placesAfterSweep }, stored, controller.signal)
      .catch((error: unknown) => console.error('Could not finish an agent install', error))
      .finally(() => jobs.delete(id))
      .then(sweep);
    jobs.set(id, { controller, done });
  };

  const planned = async (input: StartInstall): Promise<NewAgentInstall> => {
    if (input.kind === 'install') {
      const plan = await confirmedPlan(input.registryId, input.confirmed);
      await refuseInstalled(input.registryId);
      return { kind: 'install', plan, agentId: null, icon: input.icon };
    }
    const saved = await savedAgent(({ agent }) => agent.id === input.agentId);
    if (!saved) throw new InstallRefusedError(NOT_FROM_REGISTRY);
    const { agent, plan } = saved;
    if (input.kind === 'reinstall') {
      if ((await installedAgentState(saved, new Set())) !== 'missing_file') {
        throw new InstallRefusedError(`${agent.name} has no missing file to reinstall.`);
      }
      return { kind: 'reinstall', plan, agentId: agent.id, icon: null };
    }
    const next = await confirmedPlan(plan.registryId, input.confirmed);
    if (sameAgentVersion(next.version, plan.version)) {
      throw new InstallRefusedError(`${agent.name} ${plan.version} is already installed.`);
    }
    return { kind: 'update', plan: next, agentId: agent.id, icon: null };
  };

  const refuseInstalled = async (registryId: string) => {
    const saved = await savedAgent(({ plan }) => plan.registryId === registryId);
    if (saved) throw new InstallRefusedError(`${saved.agent.name} is already installed.`);
  };

  const running = async (input: StartInstall) =>
    (await listAgentInstalls(db, workspaceId)).find(
      (install) =>
        agentInstallActive(install.state) &&
        (input.kind === 'install'
          ? install.registryId === input.registryId
          : install.agentId === input.agentId),
    );

  const start: AgentInstalls['start'] = async (input) => {
    if (!deps.platform) {
      throw new InstallRefusedError(agentRefusalWords('not_available_here').detail);
    }
    await recovered;
    const active = await running(input);
    if (active) return { install: active, started: false };
    const { stored, created } = await createAgentInstall(db, workspaceId, await planned(input));
    if (!created) return { install: stored.install, started: false };
    if (input.kind === 'install') {
      try {
        await refuseInstalled(input.registryId);
      } catch (error) {
        await cancelAgentInstall(db, workspaceId, stored.install.id);
        throw error;
      }
    }
    run(stored);
    return { install: stored.install, started: true };
  };

  return {
    start,
    sweep,

    async recover() {
      recovered = interruptAgentInstalls(db, workspaceId, INTERRUPTED).catch((error: unknown) => {
        console.error('Could not settle interrupted agent installs', error);
      });
      await recovered;
      await sweep();
    },

    async preview(registryId) {
      const entry = await entryOf(registryId);
      if (!entry) return null;
      const decision = decide(entry, await context());
      const saved = await savedAgent(({ plan }) => plan.registryId === registryId);
      const download = decision.ok && decision.plan.method === 'download' ? decision.plan : null;
      return installPreview(entry, decision, {
        folder: download && engine.folderFor(download),
        home: deps.home ?? homedir(),
        signingTeam: saved?.signingTeam ?? null,
        sizeBytes:
          download &&
          (await engine.downloadSize(download.address, AbortSignal.timeout(SIZE_TIMEOUT_MS))),
      });
    },

    async cancel(id) {
      const stored = await cancelAgentInstall(db, workspaceId, id);
      if (!stored || stored.install.state === 'cancelled') jobs.get(id)?.controller.abort();
      return stored?.install ?? null;
    },

    checkUpdates: () => checkAgentUpdates({ ...deps, registry, decide, context, now }),

    async stop() {
      const active = [...jobs.values()];
      for (const { controller } of active) controller.abort();
      await interruptAgentInstalls(db, workspaceId, INTERRUPTED);
      await Promise.race([Promise.all(active.map(({ done }) => done)), pause(STOP_WAIT_MS)]);
    },

    async registryAgents(options) {
      const snapshot = await registry.snapshot(options);
      if (snapshot) await saveUpdates({ db, workspaceId, decide, context }, snapshot);
      const agents = await listRegistryAgents(db, workspaceId);
      return registryAgentList(snapshot, agents, await context(), decide);
    },

    async installedAgents() {
      const agents = await listRegistryAgents(db, workspaceId);
      return installedAgents(agents, agents.length > 0 ? await deps.programs() : new Set());
    },
  };
}

export interface MacInstallDeps {
  db: Db;
  workspaceId: string;
  secrets: SecretStore;
  registry: AcpRegistry;
  fetch: typeof fetch;
  runCommand: RunCommand;
  loginShell: string | null;
  root: string;
  platform?: MacPlatform | null;
}

export function macAgentInstalls(deps: MacInstallDeps): AgentInstalls | null {
  const { db, workspaceId, runCommand, loginShell } = deps;
  const platform = deps.platform === undefined ? macPlatform() : deps.platform;
  if (!platform) return null;
  const loginPath = loginShellPath(runCommand, loginShell);
  const loginEnv = loginShellEnv(runCommand, loginShell);
  return createAgentInstalls({
    ...deps,
    platform,
    engine: createInstallEngine({ root: deps.root, fetch: deps.fetch, runCommand }),
    programs: async () => installPrograms((await loginPath()) ?? process.env.PATH ?? null),
    test: async (name, launch, { signal, timeoutMs }) =>
      testCustomAgent(name, launch, {
        loginEnv,
        acpV2: await acpV2Enabled(db, workspaceId),
        signal,
        ...(timeoutMs ? { timeoutMs } : {}),
      }),
    inUse: folderUse(db, listProcesses),
  });
}
