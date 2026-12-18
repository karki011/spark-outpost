import { describe, expect, it } from 'vitest';
import type { SlackcliStatus } from '@spark-outpost/contracts';
import { signInCommand, slackcliLine, slackcliStep } from './slackcli-model.ts';

const BASE: SlackcliStatus = {
  path: null,
  installedBySpark: false,
  installable: true,
  version: '0.21.0',
  installedVersion: null,
  updateAvailable: false,
  signingIn: false,
  signInFailed: false,
  account: null,
  workspaces: [],
};
const INSTALLED = { ...BASE, path: '/data/slackcli/slackcli', installedBySpark: true };

describe('the slackcli card', () => {
  it('walks from install to sign-in to ready', () => {
    expect(slackcliStep(BASE)).toBe('install');
    expect(slackcliStep(INSTALLED)).toBe('sign_in');
    const ready = { ...INSTALLED, account: { status: 'ok', workspace: 'Acme', user: 'alice' } };
    expect(slackcliStep(ready as SlackcliStatus)).toBe('ready');
    expect(slackcliLine(ready as SlackcliStatus)).toBe('Signed in to Acme as alice');
  });

  it('tells an ended sign-in from Slack being unreachable', () => {
    const ended = {
      ...INSTALLED,
      account: { status: 'auth_failed', workspace: 'Acme', user: null },
    };
    const offline = {
      ...INSTALLED,
      account: { status: 'unreachable', workspace: null, user: null },
    };
    expect(slackcliStep(ended as SlackcliStatus)).toBe('sign_in_again');
    expect(slackcliStep(offline as SlackcliStatus)).toBe('unreachable');
  });

  describe('the Terminal sign-in command', () => {
    it('runs the copy that was found, quoted for the shell', () => {
      expect(signInCommand('/Users/me/.local/bin/slackcli')).toBe(
        "'/Users/me/.local/bin/slackcli' auth login-auto",
      );
      expect(signInCommand("/Users/o'neil/bin/slackcli")).toBe(
        "'/Users/o'\\''neil/bin/slackcli' auth login-auto",
      );
      expect(signInCommand('/Users/me/$&/slackcli')).toBe(
        "'/Users/me/$&/slackcli' auth login-auto",
      );
      expect(signInCommand(null)).toBe('slackcli auth login-auto');
    });
  });
});
