import { describe, expect, it } from 'vitest';
import { signInLaunch } from './sign-in.ts';

describe('signing in to a custom agent', () => {
  it('types the agent command with the sign-in arguments and keeps values out of the line', () => {
    const launch = signInLaunch(
      { command: '/Users/me/My Tools/kiro-cli', args: ['acp'], env: { KIRO_KEY: 'secret' } },
      { id: 'login', name: 'Log in', type: 'terminal', args: ['login'], env: { MODE: 'tty' } },
    );

    expect(launch).toEqual({
      firstCommand: "'/Users/me/My Tools/kiro-cli' acp login",
      env: { KIRO_KEY: 'secret', MODE: 'tty' },
    });
  });
});
