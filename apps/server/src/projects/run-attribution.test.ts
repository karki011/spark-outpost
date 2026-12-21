import { describe, expect, it } from 'vitest';
import { attribute, ownerOf, type Attribution } from './run-attribution.ts';

function attribution(
  own: string[],
  others: string[],
  ranShell = false,
  othersRanShell = false,
): Attribution {
  return { own: new Set(own), others: new Set(others), ranShell, othersRanShell };
}

describe('attributing changes in a shared checkout', () => {
  it('treats every change as the run’s own when nothing overlapped', () => {
    expect(ownerOf('a.txt', null)).toBe('own');
  });

  it('sorts paths by who wrote them', () => {
    const both = attribution(['mine.txt', 'both.txt'], ['theirs.txt', 'both.txt']);
    expect(ownerOf('mine.txt', both)).toBe('own');
    expect(ownerOf('both.txt', both)).toBe('shared');
    expect(ownerOf('theirs.txt', both)).toBe('other');
    expect(ownerOf('nobody.txt', both)).toBe('other');
    expect(ownerOf('nobody.txt', attribution([], [], true))).toBe('unsure');
    expect(ownerOf('mine.txt', attribution(['mine.txt'], [], false, true))).toBe('unsure');
    expect(ownerOf('both.txt', attribution(['both.txt'], ['both.txt'], false, true))).toBe(
      'shared',
    );
  });

  it('drops other chats’ files and flags unknown ones after shell commands', () => {
    const files = [
      { path: 'mine.txt', change: 'modified' as const },
      { path: 'theirs.txt', change: 'added' as const },
      { path: 'built.txt', change: 'added' as const },
    ];
    expect(attribute(files, attribution(['mine.txt'], ['theirs.txt']))).toEqual({
      files: [files[0]],
      ambiguous: false,
    });
    expect(attribute(files, attribution(['mine.txt'], ['theirs.txt'], true))).toEqual({
      files: [files[0], files[2]],
      ambiguous: true,
    });
  });
});
