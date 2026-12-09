import { describe, expect, it } from 'vitest';
import { repoOfPull, reviewLevelAllows, reviewLevelFor } from './github-review.ts';

const reviewer = { kind: 'spark' as const, id: 'a1' };

describe('reviewLevelFor', () => {
  it("uses a repository's own level, ignoring case, else the default", () => {
    const settings = {
      reviewer,
      defaultLevel: 'review' as const,
      repos: [{ repo: 'Acme/Widgets', level: 'approve' as const }],
    };
    expect(reviewLevelFor(settings, 'acme/widgets')).toBe('approve');
    expect(reviewLevelFor(settings, 'acme/docs')).toBe('review');
  });

  it('is off everywhere without a reviewer', () => {
    const settings = {
      reviewer: null,
      defaultLevel: 'comment' as const,
      repos: [{ repo: 'acme/widgets', level: 'approve' as const }],
    };
    expect(reviewLevelFor(settings, 'acme/widgets')).toBe('off');
    expect(reviewLevelFor(settings, 'acme/docs')).toBe('off');
  });
});

describe('levels and pulls', () => {
  it('orders levels from off to approve', () => {
    expect(reviewLevelAllows('approve', 'comment')).toBe(true);
    expect(reviewLevelAllows('comment', 'approve')).toBe(false);
    expect(reviewLevelAllows('off', 'review')).toBe(false);
  });

  it('takes the repository from a pull id', () => {
    expect(repoOfPull('acme/widgets#12')).toBe('acme/widgets');
  });
});
