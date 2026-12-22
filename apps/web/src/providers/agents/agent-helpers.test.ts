import { describe, expect, it } from 'vitest';
import type { CustomAgentProbe } from '@spark-outpost/contracts';
import { agentStatus, offerLine } from './agent-status.ts';
import { formatArgs, parseArgs } from './command-line.ts';
import { envRequest, envRows } from './env-draft.ts';

const probe = (over: Partial<CustomAgentProbe> = {}): CustomAgentProbe => ({
  models: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ],
  modes: [{ id: 'build', label: 'Build' }],
  efforts: [{ id: 'high', label: 'High' }],
  auth: [],
  current: { model: 'a', mode: 'build', effort: 'high' },
  capturedAt: '2026-12-11T00:00:00.000Z',
  ...over,
});

const signedOut = probe({
  models: [],
  modes: [],
  efforts: [],
  auth: [{ id: 'login', name: 'Log in', type: 'terminal' }],
  current: { model: null, mode: null, effort: null },
});

describe('custom agent status', () => {
  it('names each state in words', () => {
    expect(agentStatus({ probe: null, lastTest: null }).label).toBe('Not tested');
    expect(agentStatus({ probe: probe(), lastTest: null }).label).toBe('Connected · ACP agent');
    expect(agentStatus({ probe: signedOut, lastTest: null }).label).toBe('Needs sign-in');
    expect(agentStatus({ probe: { ...signedOut, auth: [] }, lastTest: null }).label).toBe(
      'Not ready',
    );
  });

  it('says what the agent offers', () => {
    expect(offerLine({ probe: probe(), lastTest: null })).toBe(
      'Offers 2 models, effort and 1 mode',
    );
    expect(offerLine({ probe: probe({ efforts: [], modes: [] }), lastTest: null })).toBe(
      'Offers 2 models',
    );
    expect(offerLine({ probe: signedOut, lastTest: null })).toBeNull();
  });
});

describe('arguments', () => {
  it('splits on spaces and keeps quoted words whole', () => {
    expect(parseArgs(` acp  --name "My agent" '' x`)).toEqual([
      'acp',
      '--name',
      'My agent',
      '',
      'x',
    ]);
  });

  it('round-trips through the field', () => {
    const args = ['acp', 'two words', "it's", ''];
    expect(parseArgs(formatArgs(args))).toEqual(args);
  });

  it('keeps both kinds of quote and backslashes', () => {
    const args = [`say "hello" to 'Bob'`, 'C:\\path', `a\\"b'`];
    expect(parseArgs(formatArgs(args))).toEqual(args);
  });
});

describe('environment rows', () => {
  it('keeps a stored secret unless the user types a new value', () => {
    const rows = envRows({ env: { LOG: 'info' }, secretEnvKeys: ['API_KEY'] });

    expect(envRequest(rows)).toEqual({ LOG: 'info', API_KEY: null });
    expect(envRequest(rows.map((row) => ({ ...row, value: row.value || 'new' })))).toEqual({
      LOG: 'info',
      API_KEY: 'new',
    });
  });

  it('drops rows without a name', () => {
    expect(envRequest([{ key: 'k', name: ' ', value: 'x', stored: false }])).toEqual({});
  });
});
