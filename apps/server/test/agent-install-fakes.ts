import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AcpRegistryEntry, ConfirmedAgent } from '@spark-outpost/contracts';
import { confirmDigest } from '../src/custom-agents/install/confirm-digest.ts';
import { decideInstall } from '../src/custom-agents/install/decide.ts';
import type { InstallEngine, MacPlatform } from '../src/custom-agents/install/engine-types.ts';
import type { DownloadPlan } from '../src/custom-agents/install/plan-schema.ts';
import type { TestInstalledAgent } from '../src/custom-agents/install/runner.ts';
import {
  createAgentInstalls,
  type AgentInstallDeps,
  type AgentInstalls,
} from '../src/custom-agents/install/service.ts';
import { sweepInstalls } from '../src/custom-agents/install/sweep.ts';
import type { RegistrySnapshot } from '../src/custom-agents/registry.ts';
import { getAgentInstall } from '../src/persistence/agent-installs.ts';
import { memorySecretStore } from '../src/setup/secrets.ts';
import { READY_PROBE } from './agent-install-support.ts';
import { eventually, type TestDb } from './support.ts';

export const PLATFORM: MacPlatform = 'darwin-aarch64';
export type HeldStep = 'download' | 'verify' | 'place' | 'test';

export function kiroEntry(version = '3.10.2', sha = 'a'): AcpRegistryEntry {
  return {
    id: 'kiro',
    name: 'Kiro',
    version,
    authors: ['AWS <kiro@example.test>'],
    website: 'https://kiro.dev/docs',
    license: 'proprietary',
    license_url: 'https://kiro.dev/license',
    icon: 'https://registry.example.test/kiro.svg',
    distribution: {
      binary: {
        [PLATFORM]: {
          archive: `https://downloads.example.test/kiro-${version}.tar.gz`,
          sha256: sha.repeat(64),
          cmd: './kiro-cli',
          args: ['acp'],
          env: { KIRO_MODE: version },
        },
      },
    },
  };
}

export const clineEntry: AcpRegistryEntry = {
  id: 'cline',
  name: 'Cline',
  version: '3.0.77',
  distribution: { npx: { package: 'cline@3.0.77', args: ['--acp'] } },
};

export function confirmEntry(entry: AcpRegistryEntry): ConfirmedAgent {
  const programs = new Set(['npx'] as const);
  const decision = decideInstall(entry, { platform: PLATFORM, programs, pins: [] });
  if (!decision.ok) throw new Error(`${entry.name} can’t be installed.`);
  return { confirm: confirmDigest(decision.plan, entry) };
}

export const confirmKiro = (version?: string, sha?: string): ConfirmedAgent =>
  confirmEntry(kiroEntry(version, sha));

function gates() {
  const held = new Map<HeldStep, Promise<void>>();
  const reached = new Set<HeldStep>();
  return {
    reached,
    hold(step: HeldStep): () => void {
      let release!: () => void;
      held.set(
        step,
        new Promise((resolve) => {
          release = () => {
            held.delete(step);
            resolve();
          };
        }),
      );
      return release;
    },
    async pass(step: HeldStep, signal?: AbortSignal): Promise<void> {
      reached.add(step);
      signal?.throwIfAborted();
      const stopped = new Promise<never>((_, reject) =>
        signal?.addEventListener('abort', () => reject(signal.reason as Error), { once: true }),
      );
      await Promise.race([held.get(step), stopped]);
    },
  };
}

export interface InstallHarness {
  root: string;
  installs: AgentInstalls;
  engine: InstallEngine;
  gate: ReturnType<typeof gates>;
  tested: { name: string; command: string; args: string[]; env: Record<string, string> }[];
  registry: { snapshot: RegistrySnapshot | null; reads: number };
  outcome: Awaited<ReturnType<TestInstalledAgent>>;
  failNext: Partial<Record<Exclude<HeldStep, 'test'>, Error>>;
  busy: Set<string>;
  secrets: AgentInstallDeps['secrets'];
  folder(version: string): string;
  settled(id: string): ReturnType<typeof getAgentInstall>;
  restarted(): AgentInstalls;
  cleanup(): Promise<void>;
}

export const READY = { problem: null, message: 'Kiro is ready.', probe: READY_PROBE };

export async function installHarness(
  t: TestDb,
  change: Partial<AgentInstallDeps> = {},
): Promise<InstallHarness> {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'spark-installs-')));
  const gate = gates();
  const folderFor = (plan: DownloadPlan) => join(root, plan.registryId, plan.version);
  const staging = (id: string) => join(root, '.staging', id);

  const failing = (step: Exclude<HeldStep, 'test'>) => {
    const error = harness.failNext[step];
    delete harness.failNext[step];
    if (error) throw error;
  };

  const engine: InstallEngine = {
    folderFor,
    downloadSize: async () => 1000,
    async download({ installId, signal }, onProgress) {
      await mkdir(staging(installId), { recursive: true });
      await writeFile(join(staging(installId), 'download.partial'), 'half');
      onProgress(500, 1000);
      await gate.pass('download', signal);
      failing('download');
      onProgress(1000, 1000);
    },
    async verify({ signal }) {
      await gate.pass('verify', signal);
      failing('verify');
    },
    async place({ plan, signal }) {
      await gate.pass('place', signal);
      failing('place');
      const folder = folderFor(plan);
      const command = join(folder, plan.command);
      await mkdir(folder, { recursive: true });
      await writeFile(command, '#!/bin/sh\n');
      await chmod(command, 0o755);
      return { folder, command, signingTeam: 'TEAM123456' };
    },
    discard: (id) => rm(staging(id), { recursive: true, force: true }),
    sweep: (input) => sweepInstalls(root, input),
  };

  const deps = (): AgentInstallDeps => ({
    db: t.db,
    workspaceId: t.workspaceId,
    secrets: harness.secrets,
    registry: {
      snapshot: async () => {
        harness.registry.reads += 1;
        return harness.registry.snapshot;
      },
    },
    engine,
    platform: PLATFORM,
    programs: async () => new Set(['npx'] as const),
    test: async (name, launch, { signal }) => {
      harness.tested.push({ name, ...launch, env: launch.env ?? {} });
      await gate.pass('test', signal);
      return harness.outcome;
    },
    inUse: async (_registryId, folder) => harness.busy.has(folder),
    home: root,
    ...change,
  });

  const harness: InstallHarness = {
    root,
    installs: null as unknown as AgentInstalls,
    engine,
    gate,
    tested: [],
    registry: {
      snapshot: { entries: [kiroEntry(), clineEntry], fetchedAt: new Date(), stale: false },
      reads: 0,
    },
    outcome: READY,
    failNext: {},
    busy: new Set(),
    secrets: memorySecretStore(),
    folder: (version) => join(root, 'kiro', version),
    settled: (id) =>
      eventually(async () => {
        const stored = await getAgentInstall(t.db, t.workspaceId, id);
        return stored?.install.finishedAt ? stored : null;
      }),
    restarted: () => createAgentInstalls(deps()),
    cleanup: () => rm(root, { recursive: true, force: true }),
  };
  harness.installs = createAgentInstalls(deps());
  return harness;
}

export function publish(harness: InstallHarness, ...entries: AcpRegistryEntry[]): void {
  harness.registry.snapshot = { entries, fetchedAt: new Date(), stale: false };
}

export async function installKiro(harness: InstallHarness): Promise<string> {
  const listed = harness.registry.snapshot?.entries.find(({ id }) => id === 'kiro');
  const { install } = await harness.installs.start({
    kind: 'install',
    registryId: 'kiro',
    confirmed: confirmEntry(listed ?? kiroEntry()),
    icon: null,
  });
  const agentId = (await harness.settled(install.id))?.install.agentId;
  if (!agentId) throw new Error('Kiro was not installed.');
  return agentId;
}
