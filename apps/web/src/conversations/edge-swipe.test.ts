import { describe, expect, it } from 'vitest';
import { drawerShift, swipeFlipsDrawer } from './edge-swipe.ts';

describe('drawerShift', () => {
  it('pulls a closed drawer in from the left edge with the finger', () => {
    expect(drawerShift(0, false, 390)).toBe(-390);
    expect(drawerShift(150, false, 390)).toBe(-240);
    expect(drawerShift(900, false, 390)).toBe(0);
  });

  it('pushes an open drawer out and never past its resting place', () => {
    expect(drawerShift(-150, true, 390)).toBe(-150);
    expect(drawerShift(80, true, 390)).toBe(0);
    expect(drawerShift(-900, true, 390)).toBe(-390);
  });
});

describe('swipeFlipsDrawer', () => {
  it('opens on a long swipe right and closes on a long swipe left', () => {
    expect(swipeFlipsDrawer(80, 0, false)).toBe(true);
    expect(swipeFlipsDrawer(-110, 0, true)).toBe(true);
    expect(swipeFlipsDrawer(40, 0, false)).toBe(false);
    expect(swipeFlipsDrawer(-80, 0, false)).toBe(false);
  });

  it('ignores a swipe that is mostly up or down', () => {
    expect(swipeFlipsDrawer(-80, 160, true)).toBe(false);
  });
});
