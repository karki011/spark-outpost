import { describe, expect, it } from 'vitest';
import { nextSize, noteCount, noteLine, sizeLabel } from './added-models.ts';

describe('added models', () => {
  it('names each size', () => {
    expect(['small', 'mid', 'top', 'frontier'].map((tier) => sizeLabel(tier as 'small'))).toEqual([
      'Small',
      'Mid',
      'Top',
      'Frontier',
    ]);
  });

  it('shows the note, or says who added the model when there is none', () => {
    expect(noteLine('  Our fine-tune  ')).toBe('Our fine-tune');
    expect(noteLine('   ')).toBe('Added by you');
  });

  it('counts characters only near the limit', () => {
    expect(noteCount('x'.repeat(99))).toBeNull();
    expect(noteCount('x'.repeat(100))).toBe('100 of 120 characters');
    expect(noteCount('x'.repeat(120))).toBe('120 of 120 characters');
  });

  it('steps through the sizes and wraps', () => {
    expect(nextSize(null, 1)).toBe('small');
    expect(nextSize(null, -1)).toBe('frontier');
    expect(nextSize('mid', 1)).toBe('top');
    expect(nextSize('frontier', 1)).toBe('small');
    expect(nextSize('small', -1)).toBe('frontier');
  });
});
