import { describe, expect, it } from 'vitest';
import { operandWords, splitCommandLine } from './commands.ts';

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

describe('a command after ||', () => {
  const afterOr = (command: string) =>
    splitCommandLine(command).map(({ tokens, afterOr: after }) => `${tokens[0]}:${after}`);

  it.each([
    ['a || b && c', ['a:false', 'b:true', 'c:true']],
    ['a || b; c && d', ['a:false', 'b:true', 'c:false', 'd:false']],
    ['a || b\nc && d', ['a:false', 'b:true', 'c:false', 'd:false']],
    ['a || b & c', ['a:false', 'b:true', 'c:false']],
    ['a || ( b ) && c', ['a:false', 'b:true', 'c:true']],
    ['a | b && c', ['a:false', 'b:false', 'c:false']],
  ])('is marked until the list ends: %s', (command, expected) => {
    expect(afterOr(command)).toEqual(expected);
  });
});

describe('the names a command is given', () => {
  it.each([
    [
      ['-f', 'a', 'b'],
      ['a', 'b'],
    ],
    [['--', '-rf'], ['-rf']],
    [
      ['-f', '--', '-x', 'y'],
      ['-x', 'y'],
    ],
    [
      ['a', '--', '-t', '--', 'b'],
      ['a', '-t', '--', 'b'],
    ],
  ])('include every word after --: %j', (args, expected) => {
    expect(operandWords(args)).toEqual(expected);
  });
});
