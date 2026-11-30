import { describe, expect, it } from 'vitest';
import type { ProviderCapabilities } from '@spark-outpost/contracts';
import { limitSwitchChoices, reachedLimit } from './limit-switch.ts';

const capabilities = {
  provider: 'claude',
  models: [
    { id: 'default', label: 'Default (recommended)', description: 'Fable 5.2 · Most capable' },
    { id: 'fable', label: 'Fable 5.2', description: null },
    { id: 'opus', label: 'Opus 5.5', description: null },
    { id: 'sonnet', label: 'Sonnet 5.5', description: null, availability: 'unusable' },
    { id: 'haiku', label: 'Haiku 5.5', description: null },
  ],
  efforts: [],
  defaultModel: 'default',
  agentDefaultModel: 'default',
  modes: [],
  defaultMode: null,
  options: [],
  capturedAt: '2026-11-30T00:00:00.000Z',
} as unknown as ProviderCapabilities;

const now = new Date('2026-11-30T12:00:00Z');
const limit = "You've hit your Fable limit · resets 11am (America/Port-au-Prince).";

describe('limit switch', () => {
  it('knows a usage limit from the turn error', () => {
    expect(reachedLimit("Claude has reached this account's usage limit. Wait for it.")).toBe(true);
    expect(reachedLimit("Claude has reached this account's weekly limit. It resets Monday.")).toBe(
      true,
    );
    expect(reachedLimit('Claude is rate limited. Try again in a minute.')).toBe(false);
    expect(reachedLimit(null)).toBe(false);
  });

  it('offers usable models other than the one at its limit', () => {
    const ids = limitSwitchChoices(capabilities, null, limit, now).map((model) => model.id);
    expect(ids).toEqual(['opus', 'haiku']);
  });

  it('leaves out the chat model when the details name none', () => {
    const ids = limitSwitchChoices(capabilities, 'opus', null, now).map((model) => model.id);
    expect(ids).toEqual(['fable', 'haiku']);
  });

  it('looks past a vendor word every model name shares', () => {
    const vendor = {
      ...capabilities,
      models: capabilities.models.map((model) =>
        model.id === 'default' ? model : { ...model, label: `Claude ${model.label}` },
      ),
    };
    const details = "Claude: you've hit your Fable limit.";
    const ids = limitSwitchChoices(vendor, null, details, now).map((model) => model.id);
    expect(ids).toEqual(['opus', 'haiku']);
  });

  it('leaves out the model the agent default stands for', () => {
    const ids = limitSwitchChoices(capabilities, null, null, now).map((model) => model.id);
    expect(ids).toEqual(['opus', 'haiku']);
  });

  it("leaves out Spark's default model when the chat has none of its own", () => {
    const sparkDefault = { ...capabilities, defaultModel: 'opus' };
    const ids = limitSwitchChoices(sparkDefault, null, null, now).map((model) => model.id);
    expect(ids).toEqual(['fable', 'haiku']);
  });
});
