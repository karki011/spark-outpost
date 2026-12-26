import { describe, expect, it } from 'vitest';
import {
  buildModelConfigOption,
  modelRows,
} from '@agentclientprotocol/claude-agent-acp/dist/session-model.js';
import { namedModel } from '../../model-access/everyday.ts';
import { cardFor } from '../../model-cards/cards.ts';
import { choices } from './session-config.ts';

const CLAUDE_354 = [
  {
    value: 'default',
    displayName: 'Default (recommended)',
    description: 'Use the default model (currently Opus 5.6) · $4/$20 per Mtok',
    resolvedModel: 'claude-opus-5-6',
  },
  {
    value: 'opus',
    displayName: 'Opus',
    description: 'Opus 5.6 · For complex work and everyday tasks',
    resolvedModel: 'claude-opus-5-6',
  },
  {
    value: 'sonnet',
    displayName: 'Sonnet',
    description: 'Sonnet 5.6 · Most efficient for simpler tasks',
    resolvedModel: 'claude-sonnet-5-6',
  },
];

function listed(models: typeof CLAUDE_354) {
  const state = { availableModels: modelRows(models), currentModelId: 'default' };
  return choices(buildModelConfigOption(state, models, false)).map((choice) => ({
    id: choice.value,
    label: choice.name,
    description: choice.description,
  }));
}

describe("the pinned claude-agent-acp adapter and Claude's default row", () => {
  it('names the version of the model it runs, which Spark reads as that listed model', () => {
    const rows = listed(CLAUDE_354);
    const version = CLAUDE_354[1]!.description.split(' · ')[0];
    expect(rows[0]).toMatchObject({ id: 'default', description: version });
    const named = namedModel('claude', rows, 'default');
    expect(named).toEqual({ id: 'default', label: 'Opus 5.6' });
    expect(cardFor(named, 'claude')?.id).toBe('claude-opus-5-6');
  });

  it('gives the full id when the model it runs has no row of its own', () => {
    const rows = listed(CLAUDE_354.filter(({ value }) => value !== 'opus'));
    expect(rows[0]).toMatchObject({ description: 'claude-opus-5-6' });
    expect(namedModel('claude', rows, 'default').label).toBe('Opus 5.6');
  });
});
