import { expect, it } from 'vitest';
import { installLimits, sizeWords } from './limits.ts';

it('keeps every other limit when one is changed', () => {
  const limits = installLimits({ maxEntries: 3 });
  expect(limits).toEqual({ ...installLimits(), maxEntries: 3 });
  expect(limits.maxRedirects).toBe(5);
});

it('says sizes in the largest whole unit', () => {
  expect(sizeWords(installLimits().maxDownloadBytes)).toBe('600 MB');
  expect(sizeWords(installLimits().maxUnpackedBytes)).toBe('2 GB');
  expect(sizeWords(12)).toBe('12 bytes');
});
