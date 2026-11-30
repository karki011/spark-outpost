import { describe, expect, it } from 'vitest';
import type { ProviderConnection } from '@spark-outpost/contracts';
import type { RunCommand } from './command.ts';
import { memorySecretStore } from './secrets.ts';
import { sendTestMessage } from './test-message.ts';

const KEY = 'sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv';

const connection = {
  method: 'cli',
  detail: 'claude 1.0',
  summary: null,
  lastTest: null,
  models: [],
  model: null,
  permission: 'ask',
  agentMode: null,
  level: 'hands-off',
  effort: null,
  verifiedAt: '2026-09-28T00:00:00.000Z',
} as ProviderConnection;

describe('sendTestMessage', () => {
  it('redacts secrets the CLI prints when the test message fails', async () => {
    const run: RunCommand = async (file) =>
      file === '/usr/bin/which'
        ? { code: 0, stdout: '/usr/local/bin/claude\n', stderr: '' }
        : { code: 1, stdout: '', stderr: `Invalid API key ${KEY}` };
    const outcome = await sendTestMessage('claude', connection, {
      run,
      loginShell: null,
      endpoints: {} as never,
      secrets: memorySecretStore(),
    });
    expect(outcome).toEqual({
      ok: false,
      message: 'The test message failed: Invalid API key [redacted:api_key]',
    });
  });

  it('asks the Claude CLI with the cheapest model the harness still uses', async () => {
    const calls: string[][] = [];
    const run: RunCommand = async (file, args) => {
      if (file === '/usr/bin/which')
        return { code: 0, stdout: '/usr/local/bin/claude\n', stderr: '' };
      calls.push(args);
      return {
        code: 0,
        stdout: JSON.stringify({ result: 'OK', modelUsage: { 'claude-haiku-4-5': {} } }),
        stderr: '',
      };
    };
    const models = [
      { id: 'haiku', label: 'Haiku 4.5' },
      { id: 'sonnet', label: 'Sonnet 5' },
      { id: 'opus', label: 'Opus 5.5' },
    ];
    await sendTestMessage(
      'claude',
      { ...connection, models },
      {
        run,
        loginShell: null,
        endpoints: {} as never,
        secrets: memorySecretStore(),
      },
    );
    expect(calls[0]).toEqual(expect.arrayContaining(['--model', 'sonnet']));
    await sendTestMessage('claude', connection, {
      run,
      loginShell: null,
      endpoints: {} as never,
      secrets: memorySecretStore(),
    });
    expect(calls[1]).not.toContain('--model');
  });

  it('tries another Claude model when the default one is at its limit', async () => {
    const calls: string[][] = [];
    const limit = "You've hit your Fable limit · resets 11am (America/Port-au-Prince).";
    const run: RunCommand = async (file, args) => {
      if (file === '/usr/bin/which')
        return { code: 0, stdout: '/usr/local/bin/claude\n', stderr: '' };
      calls.push(args);
      if (!args.includes('--model') || args.includes('sonnet')) {
        return { code: 1, stdout: JSON.stringify({ is_error: true, result: limit }), stderr: '' };
      }
      return {
        code: 0,
        stdout: JSON.stringify({ result: 'OK', modelUsage: { 'claude-opus-5-5': {} } }),
        stderr: '',
      };
    };
    const outcome = await sendTestMessage('claude', connection, {
      run,
      loginShell: null,
      endpoints: {} as never,
      secrets: memorySecretStore(),
    });
    const modelOf = (args: string[]) =>
      args.includes('--model') ? args[args.indexOf('--model') + 1] : 'default';
    expect(calls.map(modelOf)).toEqual(['default', 'sonnet', 'opus']);
    expect(outcome.ok).toBe(true);
    expect(outcome.message).toContain('by claude-opus-5-5');
    expect(outcome.message).toContain(limit);
    expect(outcome.message).toContain('Your default model is at its limit');
  });

  it('names the model at its limit when it is not the default', async () => {
    const limit = "You've hit your Sonnet limit · resets 11am.";
    const calls: string[][] = [];
    const run: RunCommand = async (file, args) => {
      if (file === '/usr/bin/which')
        return { code: 0, stdout: '/usr/local/bin/claude\n', stderr: '' };
      calls.push(args);
      if (args.some((arg) => arg.includes('sonnet'))) {
        return { code: 1, stdout: JSON.stringify({ is_error: true, result: limit }), stderr: '' };
      }
      return {
        code: 0,
        stdout: JSON.stringify({ result: 'OK', modelUsage: { 'claude-opus-5-5': {} } }),
        stderr: '',
      };
    };
    const named = {
      ...connection,
      model: 'claude-opus-5-5',
      models: [
        { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
        { id: 'claude-opus-5-5', label: 'Opus 5.5' },
      ],
    } as ProviderConnection;
    const outcome = await sendTestMessage('claude', named, {
      run,
      loginShell: null,
      endpoints: {} as never,
      secrets: memorySecretStore(),
    });
    expect(calls[0]).toContain('claude-sonnet-5-5');
    expect(calls).toHaveLength(2);
    expect(outcome.ok).toBe(true);
    expect(outcome.message).toContain('by claude-opus-5-5');
    expect(outcome.message).toContain('The model `claude-sonnet-5-5` is at its limit');
    expect(outcome.message).not.toContain('default model');
  });

  it('stops trying other models when the failure is not a limit', async () => {
    let calls = 0;
    const run: RunCommand = async (file) => {
      if (file === '/usr/bin/which')
        return { code: 0, stdout: '/usr/local/bin/claude\n', stderr: '' };
      calls += 1;
      return { code: 1, stdout: '', stderr: 'Not logged in' };
    };
    const outcome = await sendTestMessage('claude', connection, {
      run,
      loginShell: null,
      endpoints: {} as never,
      secrets: memorySecretStore(),
    });
    expect(calls).toBe(1);
    expect(outcome).toEqual({ ok: false, message: 'The test message failed: Not logged in' });
  });
});
