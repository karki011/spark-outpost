import { describe, expect, it } from 'vitest';
import type { PlanAgent } from './plan.ts';
import { suggesterChoice } from './suggester-choice.ts';

const claude = {
  id: 'claude',
  name: 'Claude',
  models: [
    { id: 'default', label: 'Default (recommended)' },
    { id: 'haiku', label: 'Haiku 5.5' },
  ],
  efforts: ['low', 'high'],
  modes: [],
  capabilities: null,
} as unknown as PlanAgent;
const unknownLists = { ...claude, models: [], efforts: [] } as PlanAgent;

const chat = (model: string | null, effort: string | null) => ({
  provider: 'claude',
  model,
  effort,
});

describe('the suggesting chat’s choice a thread starts with', () => {
  it('keeps a model and effort the agent offers, a model called default included', () => {
    expect(suggesterChoice(chat('haiku', 'low'), [claude])).toEqual({
      agent: 'claude',
      model: 'haiku',
      effort: 'low',
    });
    expect(suggesterChoice(chat('default', 'high'), [claude])).toEqual({
      agent: 'claude',
      model: 'default',
      effort: 'high',
    });
  });

  it('carries Default, or a choice the agent no longer offers, as the agent’s own default', () => {
    expect(suggesterChoice(chat(null, null), [claude])).toEqual({
      agent: 'claude',
      model: 'default',
      effort: null,
    });
    expect(suggesterChoice(chat('opus-4', 'max'), [claude])).toEqual({
      agent: 'claude',
      model: 'default',
      effort: null,
    });
    const noDefault = { ...claude, models: [{ id: 'haiku', label: 'Haiku 5.5' }] } as PlanAgent;
    expect(suggesterChoice(chat(null, null), [noDefault])).toMatchObject({ model: null });
  });

  it('keeps the suggester’s choice while the agent’s lists are not known yet', () => {
    expect(suggesterChoice(chat('haiku', 'max'), [unknownLists])).toEqual({
      agent: 'claude',
      model: 'haiku',
      effort: 'max',
    });
  });

  it('chooses nothing for an agent that is not connected', () => {
    expect(suggesterChoice(chat('haiku', 'low'), [])).toEqual({});
    expect(suggesterChoice(undefined, [claude])).toEqual({});
  });
});
