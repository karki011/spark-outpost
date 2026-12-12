import { describe, expect, it } from 'vitest';
import { baseBranchSchema } from './hosted-runs.ts';

describe('base branch names', () => {
  it('take the names git takes', () => {
    for (const name of ['main', 'release', 'feature/a+b', 'feature/café']) {
      expect(baseBranchSchema.safeParse(name).success).toBe(true);
    }
  });

  it('refuse names git refuses or reserves', () => {
    for (const name of ['HEAD', '@', 'a..b', 'x y', '-x', 'a.lock', 'a.lock/b', 'foo/', 'x~1']) {
      expect(baseBranchSchema.safeParse(name).success).toBe(false);
    }
  });
});
