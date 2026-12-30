import { describe, expect, it } from 'vitest';
import { splitCommandLine } from './commands.ts';

const chained = (command: string) =>
  splitCommandLine(command).map(
    (simple) => `${simple.tokens[0]}:${simple.chained ? 'and' : 'new'}`,
  );

describe('which commands run only when the one before them succeeded', () => {
  it.each([
    ['a && b && c', ['a:new', 'b:and', 'c:and']],
    ['a&&b', ['a:new', 'b:and']],
    ['a; b && c || d', ['a:new', 'b:new', 'c:and', 'd:new']],
    ['a | b && c', ['a:new', 'b:new', 'c:and']],
    ['a & b', ['a:new', 'b:new']],
    ['a 2>&1 && b', ['a:new', 'b:and']],
  ])('marks only what follows &&: %s', (command, expected) => {
    expect(chained(command)).toEqual(expected);
  });

  it.each([
    ['a &&\nb', ['a:new', 'b:new']],
    ['( a ) && b', ['a:new', 'b:new']],
    ['( a && b )', ['a:new', 'b:new']],
    ['a && ( b )', ['a:new', 'b:new']],
    ['x=(1\na && b)', ['x=:new', '1:new', 'a:new', 'b:new']],
    ['true # ;a && b', ['true:new', 'a:new', 'b:new']],
    ['true # x\na && b', ['true:new', 'a:new', 'b:and']],
    ['echo a#b; a && b', ['echo:new', 'a:new', 'b:and']],
  ])(
    'does not when a group, a line break or a comment mark is in the way: %s',
    (command, expected) => {
      expect(chained(command)).toEqual(expected);
    },
  );
});
