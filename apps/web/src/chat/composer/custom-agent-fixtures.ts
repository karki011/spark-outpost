import type { CustomAgent, CustomAgentProbe } from '@spark-outpost/contracts';

export const GEMINI_ID = '00000000-0000-4000-8000-0000000000a1';
export const OPENCODE_ID = '00000000-0000-4000-8000-0000000000a2';

const READY_PROBE: CustomAgentProbe = {
  models: [
    { id: 'gemini-pro', label: 'Gemini Pro' },
    { id: 'gemini-flash', label: 'Gemini Flash' },
  ],
  modes: [
    { id: 'default', label: 'Ask first' },
    { id: 'yolo', label: 'YOLO' },
    { id: 'plan', label: 'Plan' },
  ],
  efforts: [],
  auth: [{ id: 'login', name: 'Log in', type: 'terminal' }],
  current: { model: 'gemini-pro', mode: 'default', effort: null },
  capturedAt: '2026-12-11T00:00:00.000Z',
};

const SIGNED_OUT_PROBE: CustomAgentProbe = {
  models: [],
  modes: [],
  efforts: [],
  auth: [{ id: 'login', name: 'Log in', type: 'terminal' }],
  current: { model: null, mode: null, effort: null },
  capturedAt: '2026-12-11T00:00:00.000Z',
};

function agent(id: string, name: string, probe: CustomAgentProbe | null): CustomAgent {
  return {
    id,
    name,
    source: 'command',
    registryId: null,
    version: null,
    sha256: null,
    command: `/usr/local/bin/${name.toLowerCase()}`,
    args: ['--acp'],
    env: {},
    secretEnvKeys: [],
    iconVersion: null,
    installFolder: null,
    probe,
    lastTest: null,
    updateAvailable: null,
    defaults: { model: null, mode: null, effort: null },
    trustProjectFolders: true,
    knowsFolderTrust: false,
  };
}

export const GEMINI = agent(GEMINI_ID, 'Gemini', READY_PROBE);
export const OPENCODE_SIGNED_OUT = agent(OPENCODE_ID, 'OpenCode', SIGNED_OUT_PROBE);
export const UNTESTED = agent('00000000-0000-4000-8000-0000000000a3', 'Untested', null);
