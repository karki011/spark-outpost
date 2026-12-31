import { describe, expect, it } from 'vitest';
import { dragOffset, dragOutcome, dragVelocity } from './sheet-drag.ts';

const release = (offset: number, velocity = 0, locked = false) =>
  dragOutcome({ offset, velocity, height: 600, locked });

describe('dragOffset', () => {
  it('follows the finger downward and never moves the sheet above its resting place', () => {
    expect(dragOffset(120, false)).toBe(120);
    expect(dragOffset(-40, false)).toBe(0);
    expect(dragOffset(0, false)).toBe(0);
  });

  it('resists when the sheet holds unsaved input', () => {
    expect(dragOffset(200, true)).toBeLessThan(40);
    expect(dragOffset(200, true)).toBeGreaterThan(0);
  });
});

describe('dragVelocity', () => {
  it('is the speed over the last tenth of a second before release', () => {
    const moves = [
      { y: 0, time: 0 },
      { y: 10, time: 400 },
      { y: 60, time: 450 },
    ];
    expect(dragVelocity(moves, { y: 110, time: 500 })).toBe(1);
  });

  it('is zero when the finger rested before letting go', () => {
    const flick = [
      { y: 0, time: 0 },
      { y: 60, time: 50 },
    ];
    expect(dragVelocity(flick, { y: 60, time: 1050 })).toBe(0);
    expect(dragOutcome({ offset: 60, velocity: 0, height: 600, locked: false })).toBe('settle');
  });

  it('counts a release right after a fast move as a flick', () => {
    const flick = [
      { y: 0, time: 0 },
      { y: 60, time: 50 },
    ];
    expect(dragVelocity(flick, { y: 60, time: 58 })).toBeGreaterThan(1);
  });

  it('is zero with no moves and negative when the finger turns back up', () => {
    expect(dragVelocity([], { y: 5, time: 5 })).toBe(0);
    expect(dragVelocity([{ y: 200, time: 0 }], { y: 150, time: 50 })).toBe(-1);
  });
});

describe('dragOutcome', () => {
  it('dismisses past the threshold and settles before it', () => {
    expect(release(200)).toBe('dismiss');
    expect(release(100)).toBe('settle');
    expect(release(0)).toBe('settle');
  });

  it('caps the threshold on a tall sheet', () => {
    expect(dragOutcome({ offset: 170, velocity: 0, height: 2000, locked: false })).toBe('dismiss');
  });

  it('dismisses a short fast flick but not a twitch', () => {
    expect(release(40, 0.8)).toBe('dismiss');
    expect(release(10, 0.8)).toBe('settle');
  });

  it('settles when the drag was reversed before release', () => {
    expect(release(300, -0.4)).toBe('settle');
  });

  it('never dismisses a sheet with unsaved input', () => {
    expect(release(500, 2, true)).toBe('settle');
  });
});
