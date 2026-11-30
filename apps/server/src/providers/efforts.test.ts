import { describe, expect, it } from 'vitest';
import { VENDOR_CARDS } from '../model-cards/cards.ts';
import { firstReportedEffort, reportedEfforts } from './efforts.ts';

const option = (id: string) => ({ id, label: id, description: null });

describe('reported efforts', () => {
  it('uses what the agent reported, without its own default entry', () => {
    const reported = reportedEfforts('claude', [option('default'), option('low'), option('xhigh')]);
    expect(reported.map((effort) => effort.id)).toEqual(['low', 'xhigh']);
  });

  it('falls back to the catalog when nothing was reported', () => {
    expect(reportedEfforts('codex', null).map((effort) => effort.id)).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
      'ultra',
    ]);
    expect(reportedEfforts('claude', [option('default')]).map((effort) => effort.id)).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ]);
  });

  it('falls back to exactly the levels the provider’s carded models offer', () => {
    for (const provider of ['claude', 'codex', 'zai'] as const) {
      const fallback = reportedEfforts(provider, null).map((effort) => effort.id);
      const carded = new Set(
        VENDOR_CARDS.cards
          .filter((card) => card.provider === provider)
          .flatMap((card) => card.reasoning.efforts),
      );
      expect(new Set(fallback)).toEqual(carded);
    }
  });
});

describe('first reported effort', () => {
  it('takes the first source the provider reports', () => {
    expect(firstReportedEffort(['max', null, 'low'], ['low', 'high'])).toBe('low');
    expect(firstReportedEffort([null, undefined, ''], ['low'])).toBeNull();
    expect(firstReportedEffort(['max'], ['low'])).toBeNull();
  });

  it('accepts any source when the provider reports no efforts', () => {
    expect(firstReportedEffort([null, 'max'], [])).toBe('max');
  });
});
