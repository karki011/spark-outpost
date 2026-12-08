import { describe, expect, it } from 'vitest';
import { cardPlanAsked } from './plan-shown.ts';

const FROM_CARD = { count: 1, documentId: 'doc', body: '# Plan on the card' };

describe('the card plan while the Work panel has not loaded', () => {
  it('shows while the first request is pending or failed, with no cached answer', () => {
    expect(cardPlanAsked(FROM_CARD, false)).toBe(true);
  });

  it('gives way once the Work panel has its data', () => {
    expect(cardPlanAsked(FROM_CARD, true)).toBe(false);
  });

  it('does not show when no card opened the tab', () => {
    expect(cardPlanAsked({ count: 1, documentId: null, body: null }, false)).toBe(false);
    expect(cardPlanAsked({ count: 0, documentId: null, body: null }, false)).toBe(false);
  });
});
