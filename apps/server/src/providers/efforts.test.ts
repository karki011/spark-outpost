import { describe, expect, it } from 'vitest';
import { VENDOR_CARDS } from '../model-cards/cards.ts';
import { firstReportedEffort, reportedEfforts, resolveEffort } from './efforts.ts';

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

describe('the effort a turn is sent', () => {
  const sol = { efforts: ['low', 'medium', 'high', 'ultra'], defaultEffort: 'low' };
  const luna = { efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' };

  it('uses the chat’s own choice first', () => {
    expect(resolveEffort({ chosen: 'high', connection: 'ultra', model: sol })).toBe('high');
  });

  it('uses the model’s own default when nothing was chosen and setup’s medium is still saved', () => {
    expect(resolveEffort({ chosen: null, connection: 'medium', model: sol })).toBe('low');
    expect(resolveEffort({ chosen: undefined, connection: null, model: sol })).toBe('low');
  });

  it('lets a level the user saved for the provider win over the model’s default', () => {
    expect(resolveEffort({ chosen: null, connection: 'high', model: sol })).toBe('high');
  });

  it('falls back to the saved provider level when the model reports no default', () => {
    const model = { efforts: ['low', 'medium'] };
    expect(resolveEffort({ chosen: null, connection: 'medium', model })).toBe('medium');
    expect(resolveEffort({ chosen: null, connection: 'medium', model: undefined })).toBe('medium');
  });

  it('never sends a level the model does not offer', () => {
    expect(resolveEffort({ chosen: 'ultra', connection: 'medium', model: luna })).toBe('medium');
    expect(resolveEffort({ chosen: null, connection: 'ultra', model: luna })).toBe('medium');
    const none = { efforts: [], defaultEffort: null };
    expect(resolveEffort({ chosen: 'high', connection: 'medium', model: none })).toBeNull();
  });

  it('keeps a chosen level when the model’s levels are unknown', () => {
    expect(resolveEffort({ chosen: 'max', connection: 'medium', model: undefined })).toBe('max');
    expect(resolveEffort({ chosen: null, connection: null, model: undefined })).toBeNull();
  });
});
