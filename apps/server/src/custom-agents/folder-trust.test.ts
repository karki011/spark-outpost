import { describe, expect, it } from 'vitest';
import { knowsFolderTrust, withFolderTrust } from './folder-trust.ts';

const ON = { trustProjectFolders: true };
const OFF = { trustProjectFolders: false };

describe('trusting project folders for an agent, for Spark’s run only', () => {
  it('trusts Gemini through its environment variable, by path or npx package', () => {
    const byPath = withFolderTrust(ON, {
      command: '/opt/homebrew/bin/gemini',
      args: ['--acp'],
      env: { GEMINI_API_KEY: 'k' },
    });
    expect(byPath.env).toEqual({ GEMINI_CLI_TRUST_WORKSPACE: 'true', GEMINI_API_KEY: 'k' });

    const byPackage = withFolderTrust(ON, {
      command: 'npx',
      args: ['-y', '@google/gemini-cli@0.73.0', '--acp'],
    });
    expect(byPackage.env).toEqual({ GEMINI_CLI_TRUST_WORKSPACE: 'true' });
  });

  it('adds Bob’s --trust once and Kimi Code’s variable', () => {
    const bob = withFolderTrust(ON, { command: 'npx', args: ['-y', '@ibm/bob@2.1.0', 'acp'] });
    expect(bob.args).toEqual(['-y', '@ibm/bob@2.1.0', 'acp', '--trust']);
    expect(withFolderTrust(ON, bob).args).toEqual(bob.args);

    const kimi = withFolderTrust(ON, { command: '/usr/local/bin/kimi', args: ['acp'] });
    expect(kimi.env).toEqual({ KIMI_CODE_TRUST_WORKSPACE: '1' });
  });

  it('keeps a value the user set for the same variable', () => {
    const launch = withFolderTrust(ON, {
      command: 'gemini',
      args: ['--acp'],
      env: { GEMINI_CLI_TRUST_WORKSPACE: 'false' },
    });
    expect(launch.env).toEqual({ GEMINI_CLI_TRUST_WORKSPACE: 'false' });
  });

  it('changes nothing when the switch is off or the agent has no known way to trust', () => {
    const gemini = { command: 'gemini', args: ['--acp'] };
    expect(withFolderTrust(OFF, gemini)).toEqual(gemini);

    const other = { command: '/opt/agents/opencode', args: ['acp'] };
    expect(withFolderTrust(ON, other)).toEqual(other);
    expect(knowsFolderTrust(other)).toBe(false);
    expect(knowsFolderTrust(gemini)).toBe(true);
  });
});
