import { describe, expect, it } from 'vitest';
import {
  FIND_BREAK,
  findMatches,
  foundCount,
  indexFindText,
  keepMatch,
  matchFrom,
  stepMatch,
} from './find-model.ts';

const source = (id: string, text: string) => ({ id, text: indexFindText(text) });

function found(text: string, query: string): string[] {
  return findMatches([source('a', text)], query).map(({ start, end }) => text.slice(start, end));
}

describe('findMatches', () => {
  it('ignores case and accents, however the accent is written', () => {
    expect(found('Café, CAFE, cafe\u0301!', 'cafe')).toEqual(['Café', 'CAFE', 'cafe\u0301']);
    expect(found('resume', 'RÉSUMÉ')).toEqual(['resume']);
  });

  it('keeps the original offsets after characters that change length', () => {
    expect(found('İstanbul 🏕️ camp', 'istanbul')).toEqual(['İstanbul']);
    expect(found('İstanbul 🏕️ camp', 'camp')).toEqual(['camp']);
  });

  it('keeps marks that are letters of their own in other scripts', () => {
    expect(found('की', 'कि')).toEqual([]);
    expect(found('각', '가')).toEqual([]);
  });

  it('matches the same text however its characters are composed', () => {
    for (const word of ['ガイド', '한국어', 'Ångström', 'क़लम']) {
      const [composed, apart] = [word.normalize('NFC'), word.normalize('NFD')];
      expect(found(`a ${apart} b`, composed)).toEqual([apart]);
      expect(found(`a ${composed} b`, apart)).toEqual([composed]);
    }
    expect(found('カ', 'ガ')).toEqual([]);
  });

  it('ignores the case of a final sigma', () => {
    expect(found('οδος', 'ΟΔΟΣ')).toEqual(['οδος']);
    expect(found('ΟΔΟΣ', 'οδος')).toEqual(['ΟΔΟΣ']);
  });

  it('treats a run of white space as one space', () => {
    expect(found('set up\n  the camp', 'up the')).toEqual(['up\n  the']);
    expect(found('set up', '  ')).toEqual([]);
  });

  it('never matches across a break between blocks', () => {
    expect(found(`first${FIND_BREAK}second`, 'firstsecond')).toEqual([]);
    expect(found(`first${FIND_BREAK}second`, 'first second')).toEqual([]);
    expect(found(`first${FIND_BREAK}second`, FIND_BREAK)).toEqual([]);
  });

  it('counts matches that do not overlap', () => {
    expect(found('aaaa', 'aa')).toHaveLength(2);
  });

  it('reads the query as plain text', () => {
    expect(found('a.b axb (a.b)', 'a.b')).toEqual(['a.b', 'a.b']);
  });

  it('lists matches in the order of the sources', () => {
    const matches = findMatches([source('b', 'tent tent'), source('a', 'tent')], 'tent');
    expect(matches).toEqual([
      { id: 'b', start: 0, end: 4 },
      { id: 'b', start: 5, end: 9 },
      { id: 'a', start: 0, end: 4 },
    ]);
  });
});

describe('stepping', () => {
  it('visits every match once, in both directions, and wraps', () => {
    const { matches } = foundCount(3, null);
    const forward = [0, 1, 2].reduce<number[]>(
      (visited) => [...visited, stepMatch(matches, visited.at(-1) ?? null, 1)!],
      [],
    );
    expect(forward).toEqual([0, 1, 2]);
    expect(stepMatch(3, 2, 1)).toBe(0);
    expect(stepMatch(3, 0, -1)).toBe(2);
    expect(stepMatch(3, null, -1)).toBe(2);
    expect(stepMatch(0, null, 1)).toBeNull();
  });

  it('counts from one, and shows none for no match', () => {
    expect(foundCount(12, 2)).toEqual({ active: 3, matches: 12 });
    expect(foundCount(0, null)).toEqual({ active: 0, matches: 0 });
  });
});

describe('matchFrom', () => {
  const order = ['a', 'b', 'c'];
  const matches = findMatches([source('a', 'tent'), source('b', 'x tent tent')], 'tent');

  it('starts at the first match at or after the place', () => {
    expect(matchFrom(matches, order, { id: 'b', start: 0 })).toBe(1);
    expect(matchFrom(matches, order, { id: 'b', start: 7 })).toBe(2);
    expect(matchFrom(matches, order, null)).toBe(0);
  });

  it('takes the closest earlier match when none follows', () => {
    expect(matchFrom(matches, order, { id: 'c', start: 0 })).toBe(2);
    expect(matchFrom([], order, { id: 'c', start: 0 })).toBeNull();
  });
});

describe('keepMatch', () => {
  it('stays on the same match when older messages and new text add matches', () => {
    const later = findMatches(
      [source('old', 'tent tent'), source('a', 'tent, then a tent')],
      'tent',
    );
    expect(keepMatch(later, 0, { id: 'a', start: 0 })).toBe(2);
  });

  it('keeps the position in the list when the message was drawn again', () => {
    const redrawn = findMatches([source('a', 'tent'), source('b2', 'tent')], 'tent');
    expect(keepMatch(redrawn, 1, { id: 'b', start: 0 })).toBe(1);
    expect(keepMatch(redrawn.slice(0, 1), 1, { id: 'b', start: 0 })).toBe(0);
  });

  it('takes the first match when there was none, and none when all are gone', () => {
    expect(keepMatch(findMatches([source('a', 'tent')], 'tent'), null, null)).toBe(0);
    expect(keepMatch([], 1, { id: 'a', start: 0 })).toBeNull();
  });
});
