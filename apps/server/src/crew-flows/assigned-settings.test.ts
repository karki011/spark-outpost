import { describe, expect, it } from 'vitest';
import type { SparkAssignment } from '@spark-outpost/contracts';
import { assignmentFor, pickModel, type AssignFacts } from './assigned-settings.ts';

const SPARK = '8f8a3c2e-6a52-4c39-9a36-2a8c6f0d1b11';
const OTHER = '1b0e7f4d-3a9c-4d21-8e55-7c2f9b6a0e22';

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

describe('pickModel', () => {
  it('runs a tier on the user’s model for that tier, else the named model', () => {
    expect(pickModel({ tier: 'light' }, facts)).toEqual({ model: 'haiku', assigned: 'light' });
    expect(pickModel({ tier: 'heavy', model: 'opus' }, facts)).toEqual({
      model: 'opus',
      assigned: 'model',
    });
    expect(pickModel({ model: 'Sonnet 5.5' }, facts)?.model).toBe('sonnet');
    expect(pickModel({ model: 'gpt-9' }, facts)).toBeNull();
    expect(pickModel({ model: 'custom-1' }, { ...facts, models: [] })?.model).toBe('custom-1');
  });
});

describe('assignmentFor', () => {
  it('matches by Spark id', () => {
    const list = [assignment({ tier: 'light' })];
    expect(assignmentFor(list, SPARK)?.tier).toBe('light');
    expect(assignmentFor(list, OTHER)).toBeNull();
  });
});
