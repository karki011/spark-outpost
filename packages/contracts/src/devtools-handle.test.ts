import { describe, expect, it } from 'vitest';
import { DEVTOOLS_GAP, DEVTOOLS_MIN, dockDevtools } from './devtools-split.ts';

const gapOf = (height: number, share: number) => {
  const { page, devtools } = dockDevtools({ x: 0, y: 0, width: 0, height }, share);
  return { top: page.height, bottom: devtools.y, devtools: devtools.height };
};

describe('where the separator sits', () => {
  it.each([0.2, 0.45, 0.75])('leaves the gap right under the page at %s', (share) => {
    const { top, bottom } = gapOf(600, share);
    expect(bottom - top).toBe(DEVTOOLS_GAP);
  });

  it('keeps the gap on the page edge when the page minimum binds', () => {
    const { top, bottom, devtools } = gapOf(300, 0.9);
    expect(top).toBe(80);
    expect(bottom - top).toBe(DEVTOOLS_GAP);
    expect(devtools).toBe(214);
  });

  it('keeps the gap on the page edge when the tools minimum binds', () => {
    const { top, bottom, devtools } = gapOf(300, 0.05);
    expect(bottom - top).toBe(DEVTOOLS_GAP);
    expect(devtools).toBe(DEVTOOLS_MIN);
  });
});
