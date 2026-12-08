import { describe, expect, it } from 'vitest';
import { PLAN_CARD_MAX_LINES, isLongPlan, planCardTitle, planLineCount } from './plans.ts';

describe('how long a plan is', () => {
  it('counts the lines that hold text', () => {
    expect(planLineCount('# Title\n\n1. One\n   \n2. Two\n')).toBe(3);
    expect(planLineCount('')).toBe(0);
  });

  it('is long only past 12 lines', () => {
    const lines = (count: number) =>
      Array.from({ length: count }, (_, at) => `Line ${at}`).join('\n');
    expect(isLongPlan(lines(PLAN_CARD_MAX_LINES))).toBe(false);
    expect(isLongPlan(lines(PLAN_CARD_MAX_LINES + 1))).toBe(true);
  });
});

describe('the title a plan card shows', () => {
  it('is the first heading without its marks, or the first line', () => {
    expect(planCardTitle('\n## Add CSV export ##\n\nSteps')).toBe('Add CSV export');
    expect(planCardTitle('Add CSV export\n1. Step')).toBe('Add CSV export');
    expect(planCardTitle('# Support C#\n')).toBe('Support C#');
    expect(planCardTitle(' \n')).toBeNull();
  });
});
