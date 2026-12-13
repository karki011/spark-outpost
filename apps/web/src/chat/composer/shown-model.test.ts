import { describe, expect, it } from 'vitest';
import type { ChatSettings, ProviderCapabilities, Run } from '@spark-outpost/contracts';
import { run } from '../../crew/test-run.ts';
import { pickedModelName, unlistedPinName } from './shown-model.ts';

const option = (id: string, label: string) => ({ id, label, description: null });

const BEFORE_FIRST_SESSION = [
  option('default', 'Default (recommended)'),
  option('opus', 'Opus 5.5'),
  option('sonnet', 'Sonnet 5.5'),
];
const AFTER_FIRST_SESSION = [
  option('default', 'Default (recommended)'),
  option('claude-opus-5-5', 'Opus 5.5'),
  option('claude-sonnet-5-5', 'Sonnet 5.5'),
  option('claude-sonnet-5', 'Sonnet 5'),
];

const offering = (models: ReturnType<typeof option>[]) =>
  ({ models, defaultModel: 'claude-opus-5-5' }) as unknown as ProviderCapabilities;
const pinned = (model: string | null) => ({ provider: 'claude', model }) as ChatSettings;
const ranOn = (model: string, usedModel: string | null, extra: Partial<Run> = {}) =>
  run({ model, usedModel, ...extra });

describe('the name shown for a pinned model the agent no longer lists', () => {
  it('is left to the list while the pin is listed, and when nothing is pinned', () => {
    expect(unlistedPinName(pinned('sonnet'), offering(BEFORE_FIRST_SESSION), [])).toBeNull();
    expect(unlistedPinName(pinned(null), offering(AFTER_FIRST_SESSION), [])).toBeNull();
    expect(unlistedPinName(pinned('sonnet'), undefined, [])).toBeNull();
  });

  it('is the model the session reported running, never the default’s name', () => {
    const runs = [ranOn('sonnet', 'claude-sonnet-5-5')];
    expect(unlistedPinName(pinned('sonnet'), offering(AFTER_FIRST_SESSION), runs)).toBe(
      'Sonnet 5.5',
    );
    const opus = [ranOn('opus', 'claude-opus-5-5[1m]')];
    expect(unlistedPinName(pinned('opus'), offering(AFTER_FIRST_SESSION), opus)).toBe('Opus 5.5');
  });

  it('is the pin as typed until a turn has run with it', () => {
    expect(unlistedPinName(pinned('sonnet'), offering(AFTER_FIRST_SESSION), [])).toBe('Sonnet');
    const other = [ranOn('claude-opus-5-5', 'claude-opus-5-5')];
    expect(unlistedPinName(pinned('sonnet'), offering(AFTER_FIRST_SESSION), other)).toBe('Sonnet');
    const child = [ranOn('sonnet', 'claude-sonnet-5', { parentRunId: run().id })];
    expect(unlistedPinName(pinned('sonnet'), offering(AFTER_FIRST_SESSION), child)).toBe('Sonnet');
  });

  it('follows the latest turn that ran with the pin', () => {
    const runs = [ranOn('sonnet', 'claude-sonnet-5'), ranOn('sonnet', 'claude-sonnet-5-5')];
    expect(unlistedPinName(pinned('sonnet'), offering(AFTER_FIRST_SESSION), runs)).toBe(
      'Sonnet 5.5',
    );
  });

  it('is the model a turn fell back to when the agent could not take the pin', () => {
    const codex = {
      models: [option('gpt-6-sol', '6 Sol')],
      defaultModel: 'gpt-6-sol',
    } as unknown as ProviderCapabilities;
    const fellBack = run({
      provider: 'codex',
      model: 'gpt-6-sol',
      modelSwitch: {
        provider: 'codex',
        signIn: 'ChatGPT sign-in',
        from: { id: 'gpt-6-luna', label: 'gpt-6-luna' },
        to: { id: 'gpt-6-sol', label: '6 Sol' },
        learned: false,
      },
    });
    const settings = { provider: 'codex', model: 'gpt-6-luna' } as ChatSettings;
    expect(unlistedPinName(settings, codex, [fellBack])).toBe('6 Sol');
  });
});

describe('the name shown when the agent’s default model is picked', () => {
  const picked = { id: 'default', label: 'Default (recommended)', description: 'Opus 5.5 · Best' };
  const caps = offering(AFTER_FIRST_SESSION);

  it('says Default, never the model the agent suggests, before a turn ran', () => {
    expect(pickedModelName(picked, pinned(null), caps, [])).toBe('Default');
  });

  it('names the model the agent reported running on its default', () => {
    const runs = [ranOn('default', 'claude-fable-5-2')];
    expect(pickedModelName(picked, pinned(null), caps, runs)).toBe('Default · Fable 5.2');
    const terminal = [run({ model: null, usedModel: 'claude-fable-5-2' })];
    expect(pickedModelName(picked, pinned(null), caps, terminal)).toBe('Default · Fable 5.2');
  });

  it('skips a turn that reported only the agent default, never naming it a model', () => {
    const runs = [ranOn('default', 'claude-fable-5-2'), ranOn('default', 'default')];
    expect(pickedModelName(picked, pinned(null), caps, runs)).toBe('Default · Fable 5.2');
    expect(pickedModelName(picked, pinned(null), caps, [ranOn('default', 'default')])).toBe(
      'Default',
    );
  });

  it('ignores turns that ran on a model the user picked', () => {
    const runs = [ranOn('claude-opus-5-5', 'claude-opus-5-5')];
    expect(pickedModelName(picked, pinned(null), caps, runs)).toBe('Default');
  });

  it('keeps a picked model’s own name', () => {
    expect(pickedModelName(option('claude-sonnet-5-5', 'Sonnet 5.5'), pinned(null), caps, [])).toBe(
      'Sonnet 5.5',
    );
  });
});
