import { Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { buildTerrain } from './terrain.ts';

describe('Pinewater Valley', () => {
  const { targets, blocked } = buildTerrain(new Scene());

  it('leaves a clear route from every travel destination to its door', () => {
    expect(targets).toHaveLength(5);
    for (const [x, z] of targets) {
      for (let step = 0; step <= 10; step++) {
        expect(blocked(x, z + step / 10)).toBe(false);
      }
      expect(blocked(x, z - 3)).toBe(true);
    }
  });

  it('allows crossing on each bridge, keeping players out of the river and rails', () => {
    for (const z of [-18, 5, 24]) {
      for (let x = -1; x <= 7; x += 0.25) {
        expect(blocked(x, z)).toBe(false);
      }
      expect(blocked(3, z + 1.75)).toBe(true);
      expect(blocked(3, z - 4)).toBe(true);
    }
  });
});
