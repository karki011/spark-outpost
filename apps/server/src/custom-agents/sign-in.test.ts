import { describe, expect, it } from 'vitest';
import { signInLaunch, withoutAuthEnv } from './sign-in.ts';

describe('signing in to a custom agent', () => {
  it('types the agent command with the sign-in arguments and keeps values out of the line', () => {
    const launch = signInLaunch(
      { command: '/Users/me/My Tools/kiro-cli', args: ['acp'], env: { KIRO_KEY: 'secret' } },
      { id: 'login', name: 'Log in', type: 'terminal', args: ['login'], env: { MODE: 'tty' } },
    );

    expect(launch).toEqual({
      firstCommand: "'/Users/me/My Tools/kiro-cli' acp login",
      env: { KIRO_KEY: 'secret', MODE: 'tty' },
      ownFolder: false,
    });
  });

  it('stores sign-in methods without their environment values', () => {
    const probe = withoutAuthEnv({
      models: [],
      modes: [],
      efforts: [],
      auth: [
        { id: 'login', name: 'Log in', type: 'terminal', args: ['login'], env: { TOKEN: 'x' } },
      ],
      current: { model: null, mode: null, effort: null },
      capturedAt: '2026-12-11T00:00:00.000Z',
    });

    expect(probe.auth).toEqual([
      { id: 'login', name: 'Log in', type: 'terminal', args: ['login'] },
    ]);
  });
});
