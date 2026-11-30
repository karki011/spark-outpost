import { describe, expect, it } from 'vitest';
import { repoTag, strayRoots, type LinkedRepo } from './change-repos.ts';

const linked: LinkedRepo[] = [
  { id: 'a', name: 'alpha', root: '/repos/alpha' },
  { id: 'b', name: 'beta', root: '/repos/beta' },
];

const at = (root: string, position: number) => ({ root, position, projectId: null });

describe('repoTag', () => {
  it('orders linked repos by their link position', () => {
    expect(repoTag(at('/repos/beta', 1), linked)).toEqual({ repo: 'b', order: 1 });
    expect(repoTag(at('/elsewhere', 0), linked)).toEqual({ repo: 'a', order: 0 });
  });

  it('gives each unlinked root one order across runs, whatever its position', () => {
    const snapshots = [at('/gone/one', 1), at('/gone/two', 1), at('/gone/one', 2)];
    const strays = strayRoots(snapshots, linked);
    expect(strays).toEqual(['/gone/one', '/gone/two']);
    const orders = snapshots.map((snapshot) => repoTag(snapshot, linked, strays).order);
    expect(orders).toEqual([2, 3, 2]);
  });
});
