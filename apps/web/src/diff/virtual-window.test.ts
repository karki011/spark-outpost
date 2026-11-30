import { describe, expect, it } from 'vitest';
import {
  flatRows,
  folderKey,
  groupedRows,
  fileIndexAt,
  landingRow,
  parentRow,
  repoKey,
  repoRows,
} from './file-rows.ts';
import { pagesInRange, revealScrollTop, visibleRange } from './virtual-window.ts';

describe('virtual window', () => {
  it('renders only the rows in view plus a small overscan', () => {
    const input = { scrollTop: 0, viewport: 600, rowHeight: 30, count: 5000, overscan: 5 };
    expect(visibleRange(input)).toEqual({ start: 0, end: 25 });
    expect(visibleRange({ ...input, scrollTop: 30 * 4000 })).toEqual({ start: 3995, end: 4025 });
    expect(visibleRange({ ...input, scrollTop: 30 * 5000 })).toEqual({ start: 4995, end: 5000 });
    expect(visibleRange({ ...input, count: 0 })).toEqual({ start: 0, end: 0 });
    expect(visibleRange({ ...input, scrollTop: -200 })).toEqual({ start: 0, end: 25 });
  });

  it('keeps the window small however far the list scrolls', () => {
    for (const scrollTop of [0, 12_345, 99_999, 149_400]) {
      const range = visibleRange({
        scrollTop,
        viewport: 900,
        rowHeight: 30,
        count: 5000,
        overscan: 8,
      });
      expect(range.end - range.start).toBeLessThanOrEqual(30 + 16 + 1);
    }
  });

  it('scrolls just enough to reveal a row', () => {
    expect(revealScrollTop(10, 30, 0, 600)).toBe(0);
    expect(revealScrollTop(30, 30, 0, 600)).toBe(330);
    expect(revealScrollTop(2, 30, 300, 600)).toBe(60);
  });

  it('asks only for the pages that hold visible files', () => {
    const model = flatRows(5000);
    expect(pagesInRange({ start: 190, end: 230 }, (row) => fileIndexAt(model, row), 200)).toEqual([
      0, 1,
    ]);
  });
});

describe('file rows', () => {
  const folders = [
    { path: 'docs', start: 0, count: 2 },
    { path: 'src/app', start: 2, count: 3 },
  ];

  it('puts folder rows above their files and maps files back to rows', () => {
    const model = groupedRows(folders, new Set());
    expect(model.count).toBe(7);
    expect(model.at(0)).toMatchObject({ kind: 'folder', path: 'docs', position: 1, setSize: 2 });
    expect(model.at(5)).toMatchObject({ kind: 'file', index: 3, level: 2, position: 2 });
    expect(model.rowOfFile(4)).toBe(6);
    expect(parentRow(model, 5)).toBe(3);
  });

  it('hides the files of a collapsed folder', () => {
    const model = groupedRows(folders, new Set(['docs']));
    expect(model.count).toBe(5);
    expect(model.at(0)).toMatchObject({ kind: 'folder', collapsed: true });
    expect(model.rowOfFile(0)).toBeNull();
    expect(fileIndexAt(model, 2)).toBe(2);
  });
});

describe('repo rows', () => {
  const folders = [
    { path: '', repo: 'a', start: 0, count: 1 },
    { path: 'src', repo: 'a', start: 1, count: 2 },
    { path: 'src', repo: 'b', start: 3, count: 1 },
  ];

  it('puts a two-slot header above each repo, then its folders and files', () => {
    const model = repoRows(folders, new Set(), true);
    expect(model.count).toBe(11);
    expect(model.at(0)).toMatchObject({ kind: 'repo', id: 'a', count: 3, position: 1 });
    expect(model.at(1)).toMatchObject({ kind: 'tail', header: 0 });
    expect(model.at(2)).toMatchObject({ kind: 'folder', path: '', level: 2, parent: 0 });
    expect(model.at(3)).toMatchObject({ kind: 'file', index: 0, level: 3, parent: 2 });
    expect(model.at(7)).toMatchObject({ kind: 'repo', id: 'b', position: 2, setSize: 2 });
    expect(parentRow(model, 2)).toBe(0);
    expect(landingRow(model, 8, 1)).toBe(9);
    expect(landingRow(model, 8, -1)).toBe(7);
  });

  it('collapses a folder in one repo without touching the same folder in another', () => {
    const model = repoRows(folders, new Set([folderKey({ path: 'src', repo: 'a' })]), true);
    expect(model.rowOfFile(1)).toBeNull();
    expect(model.rowOfFile(3)).not.toBeNull();
  });

  it('lists files right under the repo without folders and hides a collapsed repo', () => {
    const flat = repoRows(folders, new Set(), false);
    expect(flat.at(2)).toMatchObject({ kind: 'file', index: 0, level: 2, setSize: 3, parent: 0 });
    const shut = repoRows(folders, new Set([repoKey('a')]), false);
    expect(shut.count).toBe(5);
    expect(shut.at(2)).toMatchObject({ kind: 'repo', id: 'b' });
  });

  it('keeps each file under its own repo when a repo’s files are not contiguous', () => {
    const split = [
      { path: '', repo: 'a', start: 0, count: 1 },
      { path: '', repo: 'b', start: 1, count: 1 },
      { path: 'src', repo: 'a', start: 2, count: 1 },
    ];
    const flat = repoRows(split, new Set(), false);
    const files = Array.from({ length: flat.count }, (_, row) => flat.at(row))
      .filter((row) => row.kind === 'file')
      .map((row) => [row.parent, row.index, row.position]);
    expect(files).toEqual([
      [0, 0, 1],
      [0, 2, 2],
      [4, 1, 1],
    ]);
    expect(flat.rowOfFile(1)).toBe(6);
  });
});
