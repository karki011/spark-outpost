import { randomUUID } from 'node:crypto';
import type { CustomAgentProbe } from '@spark-outpost/contracts';
import type { DownloadPlan, PackagePlan } from '../src/custom-agents/install/plan-schema.ts';
import type { InstallCommit } from '../src/persistence/registry-agents.ts';

export function downloadPlan(change: Partial<DownloadPlan> = {}): DownloadPlan {
  return {
    method: 'download',
    registryId: 'kiro',
    name: 'Kiro',
    maker: 'AWS',
    version: '3.10.2',
    link: 'https://kiro.dev/docs/cli/acp/',
    platform: 'darwin-aarch64',
    address: 'https://downloads.example.test/kiro-3.10.2.tar.gz',
    sha256: 'a'.repeat(64),
    command: './kiro-cli',
    args: ['acp'],
    env: {},
    ...change,
  };
}

export function packagePlan(change: Partial<PackagePlan> = {}): PackagePlan {
  return {
    method: 'npx',
    registryId: 'cline',
    name: 'Cline',
    maker: 'Cline',
    version: '3.0.77',
    link: 'https://cline.bot/cli',
    package: 'cline@3.0.77',
    args: ['--acp'],
    env: {},
    ...change,
  };
}

export const READY_PROBE: CustomAgentProbe = {
  models: [{ id: 'small', label: 'Small' }],
  modes: [],
  efforts: [],
  auth: [],
  current: { model: 'small', mode: null, effort: null },
  capturedAt: '2026-12-21T00:00:00.000Z',
};

export function installCommit(change: Partial<InstallCommit> = {}): InstallCommit {
  return {
    newAgentId: randomUUID(),
    command: '/agents/kiro/3.10.2/kiro-cli',
    args: ['acp'],
    env: {},
    secretEnvKeys: [],
    installFolder: '/agents/kiro/3.10.2',
    signingTeam: null,
    probe: READY_PROBE,
    defaults: READY_PROBE.current,
    test: { problem: null, message: 'Kiro is ready.' },
    ...change,
  };
}
