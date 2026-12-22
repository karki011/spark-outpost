import { describe, expect, it } from 'vitest';
import { agentDefinitions } from '../agents/acp/agents.ts';
import { agentEnvironment } from '../agents/acp/agent-env.ts';
import { memorySecretStore, customAgentSecret } from '../setup/secrets.ts';
import { splitAgentEnv } from './env.ts';
import { customAgentLaunch } from './launch.ts';
import { readAgentSecrets, saveAgentSecrets } from './secrets.ts';

const AGENT = {
  source: 'command' as const,
  installFolder: null,
  command: '/opt/agents/kiro',
  args: ['acp'],
  env: { KIRO_REGION: 'eu' },
  secretEnvKeys: ['KIRO_API_KEY'],
  trustProjectFolders: true,
};

describe('custom agent environment', () => {
  it('keeps secret-looking values out of the saved environment', () => {
    const split = splitAgentEnv(
      {
        KIRO_REGION: 'eu',
        KIRO_API_KEY: 'sk-live-1234567890abcdef',
        OPAQUE: 'Zx81Qp0Lm2Rt7Yv4Bn6Kc9Wd',
      },
      {},
    );

    expect(split.env).toEqual({ KIRO_REGION: 'eu' });
    expect(Object.keys(split.secrets).sort()).toEqual(['KIRO_API_KEY', 'OPAQUE']);
  });

  it('keeps a stored secret when its value is sent as null', () => {
    const split = splitAgentEnv({ KIRO_API_KEY: null, GONE: null }, { KIRO_API_KEY: 'stored' });

    expect(split.secrets).toEqual({ KIRO_API_KEY: 'stored' });
  });

  it('merges keychain values over the saved environment in the launch', () => {
    const launch = customAgentLaunch(AGENT, { KIRO_API_KEY: 'secret', OTHER: 'ignored' });

    expect(launch).toEqual({
      command: '/opt/agents/kiro',
      args: ['acp'],
      env: { KIRO_REGION: 'eu', KIRO_API_KEY: 'secret' },
    });
  });

  it('starts a registry package outside the project, and any other agent inside it', () => {
    const ownFolder = (over: object) => customAgentLaunch({ ...AGENT, ...over }, {}).ownFolder;

    expect(ownFolder({ source: 'registry', command: 'npx' })).toBe(true);
    expect(ownFolder({ source: 'registry', installFolder: '/data/kiro/1' })).toBeUndefined();
    expect(ownFolder({ command: 'npx' })).toBeUndefined();
  });

  it('starts a custom agent from the inherited environment only', async () => {
    const env = await agentEnvironment(
      {
        definition: agentDefinitions.acp,
        env: { PATH: '/usr/bin', HOME: '/Users/me', AWS_PROFILE: 'work', GH_TOKEN: 'x' },
      },
      '/tmp/home',
    );

    expect(env).toEqual({ PATH: '/usr/bin', HOME: '/Users/me' });
  });

  it('stores secret values under the agent’s keychain account', async () => {
    const secrets = memorySecretStore();
    await saveAgentSecrets(secrets, 'a1', { KIRO_API_KEY: 'secret' });

    expect(await secrets.get(customAgentSecret('a1'))).toBe('{"KIRO_API_KEY":"secret"}');
    expect(await readAgentSecrets(secrets, 'a1')).toEqual({ KIRO_API_KEY: 'secret' });

    await saveAgentSecrets(secrets, 'a1', {});
    expect(await secrets.get(customAgentSecret('a1'))).toBeNull();
  });

  it('reads a damaged keychain entry as no secrets', async () => {
    const secrets = memorySecretStore({ [customAgentSecret('a2')]: 'not json' });

    expect(await readAgentSecrets(secrets, 'a2')).toEqual({});
  });
});
