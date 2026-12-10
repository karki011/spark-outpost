import { describe, expect, it } from 'vitest';
import { missingNote } from './review-place.ts';

describe('the review folder note', () => {
  it('stays within its stored limit for a very long path and keeps the explanation', () => {
    const note = missingNote(`/Users/me/${'deep/'.repeat(300)}widgets`);
    expect(note.length).toBeLessThanOrEqual(1000);
    expect(note).toMatch(/^Linked at ….*widgets · folder missing, so the review had no checkout/);
  });

  it('leaves an ordinary path whole', () => {
    expect(missingNote('~/code/widgets')).toBe(
      'Linked at ~/code/widgets · folder missing, so the review had no checkout. Locate the folder from the pull request.',
    );
  });
});
