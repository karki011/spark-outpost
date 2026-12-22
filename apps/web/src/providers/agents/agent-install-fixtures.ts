import type {
  AgentInstall,
  AgentInstallPreview,
  CustomAgent,
  RegistryAgent,
} from '@spark-outpost/contracts';

export const AGENT_ID = '3f0c1f6e-6d0f-4d7e-9a55-0d7c9f1f2a01';
export const INSTALL_ID = '3f0c1f6e-6d0f-4d7e-9a55-0d7c9f1f2a02';
export const SHA = 'ab'.repeat(32);
export const CONFIRM = 'cd'.repeat(32);

export function registryAgent(over: Partial<RegistryAgent> = {}): RegistryAgent {
  return {
    registryId: 'goose',
    name: 'goose',
    maker: 'Block',
    version: '1.63.0',
    description: 'A local, extensible agent',
    license: 'Apache-2.0',
    link: 'https://example.com/goose',
    hasIcon: false,
    method: 'download',
    refusal: null,
    installed: null,
    ...over,
  };
}

export function installPreview(over: Partial<AgentInstallPreview> = {}): AgentInstallPreview {
  return {
    registryId: 'goose',
    name: 'goose',
    maker: 'Block',
    version: '1.63.0',
    method: 'download',
    refusal: null,
    address: 'https://downloads.example.com/goose.tar.bz2',
    host: 'downloads.example.com',
    sizeBytes: 50 * 1024 * 1024,
    sha256: SHA,
    package: null,
    savedIn: '~/Library/Application Support/Spark Outpost/agents/goose/1.63.0',
    runs: ['goose', 'acp'],
    env: {},
    license: 'Apache-2.0',
    licenseLink: 'https://example.com/license',
    link: 'https://example.com/goose',
    signingTeam: null,
    confirm: CONFIRM,
    ...over,
  };
}

export function agentInstall(over: Partial<AgentInstall> = {}): AgentInstall {
  return {
    id: INSTALL_ID,
    kind: 'install',
    registryId: 'goose',
    name: 'goose',
    version: '1.63.0',
    method: 'download',
    agentId: null,
    state: 'downloading',
    receivedBytes: 10 * 1024 * 1024,
    totalBytes: 50 * 1024 * 1024,
    failure: null,
    test: null,
    startedAt: '2026-12-21T10:00:00.000Z',
    finishedAt: null,
    ...over,
  };
}

export function savedAgent(over: Partial<CustomAgent> = {}): CustomAgent {
  return {
    id: AGENT_ID,
    name: 'goose',
    source: 'registry',
    registryId: 'goose',
    version: '1.63.0',
    sha256: SHA,
    command: '/data/agents/goose/1.63.0/goose',
    args: ['acp'],
    env: {},
    secretEnvKeys: [],
    iconVersion: null,
    installFolder: '/data/agents/goose/1.63.0',
    probe: {
      models: [{ id: 'm', label: 'Model M' }],
      modes: [],
      efforts: [],
      auth: [],
      current: { model: 'm', mode: null, effort: null },
      capturedAt: '2026-12-21T10:00:00.000Z',
    },
    lastTest: { problem: null, message: 'goose is ready.' },
    updateAvailable: null,
    defaults: { model: null, mode: null, effort: null },
    trustProjectFolders: true,
    knowsFolderTrust: false,
    ...over,
  };
}
