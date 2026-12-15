import { describe, expect, it } from 'vitest';
import { DEVTOOLS_GAP, DEVTOOLS_MIN, dockDevtools } from './devtools-dock.ts';
import { clampDevtoolsShare } from './devtools-split.ts';

describe('dockDevtools', () => {
  it('puts developer tools under the page inside the same bounds', () => {
    const bounds = { x: 400, y: 90, width: 800, height: 606 };
    const { page, devtools } = dockDevtools(bounds);
    expect(page).toEqual({ x: 400, y: 90, width: 800, height: 330 });
    expect(devtools).toEqual({ x: 400, y: 426, width: 800, height: 270 });
    expect(page.height + DEVTOOLS_GAP + devtools.height).toBe(bounds.height);
  });

  it('gives the share the user chose to developer tools', () => {
    const bounds = { x: 0, y: 0, width: 800, height: 1006 };
    const tall = dockDevtools(bounds, 0.75);
    expect(tall.devtools.height).toBe(750);
    expect(tall.page.height).toBe(250);
    const short = dockDevtools(bounds, 0.2);
    expect(short.devtools.height).toBe(200);
    expect(short.page.height).toBe(800);
    expect(short.page.height + DEVTOOLS_GAP + short.devtools.height).toBe(bounds.height);
  });

  it('keeps both panes usable whatever share is asked for', () => {
    const bounds = { x: 0, y: 0, width: 800, height: 1006 };
    expect(dockDevtools(bounds, 0.99).page.height).toBe(100);
    expect(dockDevtools(bounds, 0.01).devtools.height).toBe(100);
    expect(dockDevtools(bounds, Number.NaN).page.height).toBe(dockDevtools(bounds).page.height);
    const thin = dockDevtools({ x: 0, y: 0, width: 300, height: 406 }, 0.05);
    expect(thin.devtools.height).toBe(DEVTOOLS_MIN);
    expect(thin.page.height).toBe(400 - DEVTOOLS_MIN);
    const squeezed = dockDevtools({ x: 0, y: 0, width: 300, height: 120 }, 0.9);
    expect(squeezed.page.height).toBe(80);
    expect(squeezed.devtools.height).toBe(34);
  });

  it('clamps a share to what the dock accepts', () => {
    expect(clampDevtoolsShare(0.5)).toBe(0.5);
    expect(clampDevtoolsShare(2)).toBe(0.9);
    expect(clampDevtoolsShare(-1)).toBe(0.1);
    expect(clampDevtoolsShare(Number.NaN)).toBe(0.45);
  });

  it('keeps the page a minimum height and never leaves the bounds', () => {
    const { page, devtools } = dockDevtools({ x: 0, y: 10, width: 300, height: 100 });
    expect(page.height).toBe(80);
    expect(devtools).toEqual({ x: 0, y: 96, width: 300, height: 14 });
    const tiny = dockDevtools({ x: 0, y: 0, width: 300, height: 40 });
    expect(tiny.page.height).toBe(34);
    expect(tiny.devtools.height).toBe(0);
  });
});
