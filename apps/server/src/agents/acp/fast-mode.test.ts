import * as acp from '@agentclientprotocol/sdk/unstable';
import { describe, expect, it } from 'vitest';
import type { AgentSettings } from '../../providers/provider.ts';
import { agentDefinitions } from './agents.ts';
import { applySessionSettings } from './apply-settings.ts';
import { capabilitiesFrom, fastToggle } from './capabilities.ts';
import { CLAUDE_FAST_OPTION, CODEX_FAST_OPTION, fastOptionOf } from './fast-option.ts';

const model = (current: string): acp.SessionConfigOption => ({
  id: 'model',
  name: 'Model',
  category: 'model',
  type: 'select',
  currentValue: current,
  options: [
    { value: 'gpt-6.2-sol', name: '6.2 Sol' },
    { value: 'slow-one', name: 'Slow One' },
  ],
});

const mode: acp.SessionConfigOption = {
  id: 'mode',
  name: 'Mode',
  category: 'mode',
  type: 'select',
  currentValue: 'read-only',
  options: [{ value: 'read-only', name: 'Read-only' }],
};

const toggle = (id: string, on: boolean): acp.SessionConfigOption => ({
  id,
  name: 'Fast mode',
  description: '1.5x speed, increased usage',
  category: 'model_config',
  type: 'boolean',
  currentValue: on,
});

const personality: acp.SessionConfigOption = {
  id: 'personality',
  name: 'Personality',
  category: 'model_config',
  type: 'boolean',
  currentValue: false,
};

const FAST_MODELS = ['gpt-6.2-sol'];

function fakeCodex(
  startModel: string,
  startFast: boolean,
  refusesFast = false,
  speedSelect = false,
) {
  const calls: { configId: string; value: unknown }[] = [];
  let current = startModel;
  let fast = startFast;
  const options = () => [
    mode,
    model(current),
    ...(FAST_MODELS.includes(current)
      ? [
          speedSelect
            ? {
                id: CODEX_FAST_OPTION,
                type: 'select',
                name: 'Speed',
                currentValue: fast ? 'fast' : 'off',
                options: [
                  { value: 'off', name: 'Standard' },
                  { value: 'fast', name: 'Fast' },
                ],
              }
            : toggle(CODEX_FAST_OPTION, fast),
        ]
      : []),
  ];
  const ctx = {
    request: (method: string, params: { configId: string; value: unknown }) => {
      if (method !== acp.methods.agent.session.setConfigOption) return Promise.resolve({});
      calls.push({ configId: params.configId, value: params.value });
      if (params.configId === CODEX_FAST_OPTION && refusesFast) {
        return Promise.reject(new Error('Fast mode is not available on this plan'));
      }
      if (params.configId === 'model') current = String(params.value);
      if (params.configId === CODEX_FAST_OPTION)
        fast = params.value === true || params.value === 'fast';
      return Promise.resolve({ configOptions: options() });
    },
  } as unknown as Pick<acp.ClientContext, 'request'>;
  const session = {
    sessionId: 's',
    newSessionResponse: { sessionId: 's', configOptions: options() } as acp.NewSessionResponse,
  };
  return { ctx, session, calls };
}

const definition = { ...agentDefinitions.codex, name: 'Codex', conversationMode: 'read-only' };

const settings = (chosen: string, fast: boolean): AgentSettings => ({
  method: 'cli',
  model: chosen,
  modelLabel: null,
  effort: null,
  options: fast ? { [CODEX_FAST_OPTION]: true } : {},
});

describe('which option is an agent’s fast mode', () => {
  it('is the adapter’s own id, per agent', () => {
    expect(fastOptionOf('codex')).toBe('fast-mode');
    expect(fastOptionOf('claude')).toBe('fast');
    expect(fastOptionOf('zai')).toBe(CLAUDE_FAST_OPTION);
    expect(fastOptionOf('someone-else')).toBeNull();
    expect(fastOptionOf('constructor')).toBeNull();
  });

  it('rejects unrelated options and unrecognized speed choices', () => {
    expect(fastToggle([toggle('fast-mode', false)], 'fast-mode')?.id).toBe('fast-mode');
    expect(fastToggle([toggle('fast', false)], 'fast-mode')).toBeNull();
    const asSelect: acp.SessionConfigOption = {
      id: 'fast-mode',
      name: 'Fast mode',
      type: 'select',
      currentValue: 'off',
      options: [
        { value: 'off', name: 'Off' },
        { value: 'on', name: 'On' },
      ],
    };
    expect(fastToggle([asSelect], 'fast-mode')).toBeNull();
    expect(fastToggle([toggle('fast-mode', true)], undefined)).toBeNull();
  });
});

describe('what a session reports about fast mode', () => {
  it('says whether the current model offers it and keeps it out of the generic options', () => {
    const offered = capabilitiesFrom(
      [model('gpt-6.2-sol'), toggle('fast-mode', false), personality],
      undefined,
      'fast-mode',
    );
    expect(offered.fast).toEqual([{ model: 'gpt-6.2-sol', offered: true }]);
    expect(offered.options?.map((option) => option.id)).toEqual(['personality']);
    const missing = capabilitiesFrom([model('slow-one'), personality], undefined, 'fast-mode');
    expect(missing.fast).toEqual([{ model: 'slow-one', offered: false }]);
  });

  it('reports nothing for an agent with no fast option, and lists the option as before', () => {
    const report = capabilitiesFrom([model('gpt-6.2-sol'), toggle('fast-mode', false)]);
    expect(report.fast).toBeUndefined();
    expect(report.options?.map((option) => option.id)).toEqual(['fast-mode']);
  });
});

describe('applying fast mode to a session', () => {
  it.each([true, false])('maps Fast = %s to the Codex speed selector', async (wanted) => {
    const { ctx, session, calls } = fakeCodex('gpt-6.2-sol', !wanted, false, true);
    const applied = await applySessionSettings(
      ctx,
      session,
      definition,
      settings('gpt-6.2-sol', wanted),
    );
    expect(calls).toEqual([{ configId: CODEX_FAST_OPTION, value: wanted ? 'fast' : 'off' }]);
    expect(applied.values[CODEX_FAST_OPTION]).toBe(wanted);
    expect(applied.notes).toEqual([]);
  });

  it('turns it on after the model, once', async () => {
    const { ctx, session, calls } = fakeCodex('slow-one', false);
    const applied = await applySessionSettings(
      ctx,
      session,
      definition,
      settings('gpt-6.2-sol', true),
    );
    expect(calls).toEqual([
      { configId: 'model', value: 'gpt-6.2-sol' },
      { configId: 'fast-mode', value: true },
    ]);
    expect(applied.values).toMatchObject({ 'fast-mode': true });
    expect(applied.capabilities.fast).toEqual([{ model: 'gpt-6.2-sol', offered: true }]);
    expect(applied.notes).toEqual([]);
  });

  it('sends nothing and says so when the model does not offer it', async () => {
    const { ctx, session, calls } = fakeCodex('slow-one', false);
    const applied = await applySessionSettings(
      ctx,
      session,
      definition,
      settings('slow-one', true),
    );
    expect(calls).toEqual([]);
    expect(applied.notes).toEqual(["Slow One doesn't offer fast mode; running at standard speed"]);
    expect(applied.capabilities.fast).toEqual([{ model: 'slow-one', offered: false }]);
  });

  it('turns it off in a kept session when the chat no longer wants it', async () => {
    const { ctx, session, calls } = fakeCodex('gpt-6.2-sol', true);
    const applied = await applySessionSettings(
      ctx,
      session,
      definition,
      settings('gpt-6.2-sol', false),
    );
    expect(calls).toEqual([{ configId: 'fast-mode', value: false }]);
    expect(applied.values).toMatchObject({ 'fast-mode': false });
  });

  it('leaves a session alone when it already matches', async () => {
    const on = fakeCodex('gpt-6.2-sol', true);
    await applySessionSettings(on.ctx, on.session, definition, settings('gpt-6.2-sol', true));
    expect(on.calls).toEqual([]);
    const off = fakeCodex('slow-one', false);
    const applied = await applySessionSettings(
      off.ctx,
      off.session,
      definition,
      settings('slow-one', false),
    );
    expect(off.calls).toEqual([]);
    expect(applied.notes).toEqual([]);
  });

  it('keeps the turn going at standard speed when the agent refuses it', async () => {
    const { ctx, session } = fakeCodex('gpt-6.2-sol', false, true);
    const applied = await applySessionSettings(
      ctx,
      session,
      definition,
      settings('gpt-6.2-sol', true),
    );
    expect(applied.notes).toEqual(["Codex couldn't turn fast mode on"]);
    expect(applied.values).toMatchObject({ 'fast-mode': false });
  });
});
