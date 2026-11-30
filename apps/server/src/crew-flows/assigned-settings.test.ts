import { describe, expect, it } from 'vitest';
import type { SparkAssignment } from '@spark-outpost/contracts';
import type { SparkRunSettings } from '../orchestration/spark-settings.ts';
import { applyAssignment, assignmentFor, type AssignFacts } from './assigned-settings.ts';

const SPARK = '8f8a3c2e-6a52-4c39-9a36-2a8c6f0d1b11';
const OTHER = '1b0e7f4d-3a9c-4d21-8e55-7c2f9b6a0e22';

const own: SparkRunSettings = {
  provider: 'claude',
  model: 'opus',
  effort: 'high',
  agentMode: 'default',
  agentFrom: 'spark',
  modeFrom: 'spark',
};

const facts: AssignFacts = {
  tiers: [
    { tier: 'light', label: 'Haiku 4.5', name: 'haiku', id: 'haiku', chosen: false },
    { tier: 'medium', label: 'Sonnet 5.5', name: 'sonnet', id: 'sonnet', chosen: false },
  ],
  models: [
    { id: 'haiku', label: 'Haiku 4.5', description: null },
    { id: 'sonnet', label: 'Sonnet 5.5', description: null },
    { id: 'opus', label: 'Opus 5.5', description: null },
  ],
  efforts: ['low', 'medium', 'high'],
};

function assignment(fields: Partial<SparkAssignment>): SparkAssignment {
  return { sparkId: SPARK, name: 'Reviewer', ...fields };
}

describe('applyAssignment', () => {
  it('keeps the Spark’s own settings when the lead assigned nothing', () => {
    expect(applyAssignment(own, null, facts)).toEqual({ settings: own, assigned: null });
  });

  it('runs a tier on the user’s model for that tier and keeps a reported effort', () => {
    const result = applyAssignment(own, assignment({ tier: 'light' }), facts);
    expect(result.settings).toMatchObject({ model: 'haiku', effort: 'high', agentMode: 'default' });
    expect(result.assigned).toBe('light');
  });

  it('finds a named model by its label and takes the assigned effort', () => {
    const result = applyAssignment(own, assignment({ model: 'Sonnet 5.5', effort: 'Low' }), facts);
    expect(result.settings).toMatchObject({ model: 'sonnet', effort: 'low' });
    expect(result.assigned).toBe('model');
  });

  it('drops an effort the agent does not report', () => {
    const result = applyAssignment(own, assignment({ tier: 'medium', effort: 'max' }), facts);
    expect(result.settings.effort).toBe('high');
    const none = applyAssignment(
      { ...own, effort: 'xhigh' },
      assignment({ tier: 'medium' }),
      facts,
    );
    expect(none.settings.effort).toBeNull();
  });

  it('falls back to the model when the tier has no line', () => {
    const result = applyAssignment(own, assignment({ tier: 'heavy', model: 'opus' }), facts);
    expect(result).toMatchObject({ settings: { model: 'opus' }, assigned: 'model' });
  });

  it('keeps the Spark’s own model when neither the tier nor the model is known', () => {
    const tierOnly = applyAssignment(own, assignment({ tier: 'heavy' }), facts);
    expect(tierOnly).toEqual({ settings: own, assigned: null });
    const unknown = applyAssignment(own, assignment({ model: 'gpt-9' }), facts);
    expect(unknown).toEqual({ settings: own, assigned: null });
  });

  it('takes any model when the agent lists none', () => {
    const result = applyAssignment(own, assignment({ model: 'custom-1' }), {
      ...facts,
      models: [],
    });
    expect(result.settings.model).toBe('custom-1');
  });
});

describe('the effort for an assigned model', () => {
  it('follows the levels that model reports, not the agent’s list', () => {
    const perModel: AssignFacts = {
      ...facts,
      models: facts.models.map((model) =>
        model.id === 'haiku' ? { ...model, efforts: ['low', 'medium'] } : model,
      ),
    };
    const kept = applyAssignment(own, assignment({ tier: 'light' }), perModel);
    expect(kept.settings.effort).toBeNull();
    const picked = applyAssignment(own, assignment({ tier: 'light', effort: 'medium' }), perModel);
    expect(picked.settings.effort).toBe('medium');
  });
});

describe('assignmentFor', () => {
  it('matches by Spark id', () => {
    const list = [assignment({ tier: 'light' })];
    expect(assignmentFor(list, SPARK)?.tier).toBe('light');
    expect(assignmentFor(list, OTHER)).toBeNull();
  });
});
