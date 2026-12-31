import { programBase } from './commands.ts';
import { moveSources } from './write-targets.ts';

const QUOTING = /["'\\]/g;
const OPENERS = /[`(]/g;
const CONTINUED_LINE = /\\\n/g;
const REDIRECT = /(?<![<>&])[&\d]?>>?\|?[ \t]*([^\s;&|<>]+)/g;
const INPUT = /(?<!<)<(?!<)[ \t]*([^\s;&|<>]+)/g;
const IN_PLACE = /^-(?:i|I)|^--in-place/;
const SEGMENT_BREAK = /[;|&\n]+/;
const SUBSTITUTED = '$_';
const DISCARDED = /^\/dev\/(?:null|tty|std\w+|fd\/\d+)$/;
const WRITE_PROGRAMS = new Set(['touch', 'tee', 'cp', 'truncate', 'ln', 'install']);
const DIRECTORY_PROGRAMS = new Set(['cd', 'pushd', 'chdir']);
const DELETE_PROGRAMS = new Set(['rm', 'rmdir', 'unlink', 'shred', 'srm', 'trash']);

export interface RawFindings {
  written: string[];
  deleted: string[];
  moved: string[];
  entered: string[];
}

type Effect = 'write' | 'delete' | 'move';

function bare(command: string): string {
  return command.replace(CONTINUED_LINE, ' ').replace(QUOTING, '').replace(OPENERS, ' ');
}

function word(token: string): string {
  return token.replace(/\)+$/, '').replace(/^.*\)/, SUBSTITUTED);
}

function operand(token: string): string[] {
  if (!token.startsWith('-')) return [word(token)];
  const value = /^--?[\w-]*=(.+)$/.exec(token) ?? /^-[A-Za-z]+([/~$.].*)$/.exec(token);
  return value ? [word(value[1]!)] : [];
}

interface Flags {
  lastInPlace: number;
  lastDelete: number;
}

function effect(tokens: readonly string[], index: number, flags: Flags): Effect | null {
  const name = programBase(tokens[index]!);
  if (index > 0 && programBase(tokens[index - 1]!) === 'worktree') {
    if (name === 'add') return 'write';
    if (name === 'remove') return 'delete';
  }
  if (name === 'sed') return flags.lastInPlace > index ? 'write' : null;
  if (name === 'find') return flags.lastDelete > index ? 'delete' : null;
  if (name === 'mv') return 'move';
  if (DELETE_PROGRAMS.has(name)) return 'delete';
  return WRITE_PROGRAMS.has(name) ? 'write' : null;
}

interface Run {
  effect: Effect;
  tokens: string[];
}

function addAll(list: string[], words: readonly string[]): void {
  for (const added of words) list.push(added);
}

function enteredWord(tokens: readonly string[], from: number): string {
  for (let index = from; index < tokens.length; index++) {
    if (tokens[index] === '-' || !tokens[index]!.startsWith('-')) return word(tokens[index]!);
  }
  return '~';
}

function operandsOf(tokens: readonly string[]): string[] {
  const end = tokens.indexOf('--');
  if (end < 0) return tokens.flatMap(operand);
  return [...tokens.slice(0, end).flatMap(operand), ...tokens.slice(end + 1).map(word)];
}

function addRun(found: RawFindings, run: Run): void {
  if (run.effect !== 'delete') addAll(found.written, operandsOf(run.tokens));
}

function addSegment(found: RawFindings, segment: string): void {
  const tokens = segment
    .replace(REDIRECT, ' ')
    .replace(INPUT, ' ')
    .split(/\s+/)
    .filter((token) => token !== '' && !/[<>]/.test(token));
  const flags: Flags = {
    lastInPlace: tokens.findLastIndex((token) => IN_PLACE.test(token)),
    lastDelete: tokens.lastIndexOf('-delete'),
  };
  const first: Record<Effect, number> = { write: -1, delete: -1, move: -1 };
  let run: Run | null = null;
  for (let index = 0; index < tokens.length; index++) {
    if (DIRECTORY_PROGRAMS.has(programBase(tokens[index]!))) {
      found.entered.push(enteredWord(tokens, index + 1));
    }
    run?.tokens.push(tokens[index]!);
    const does = effect(tokens, index, flags);
    if (does === null) continue;
    if (run) addRun(found, run);
    run = { effect: does, tokens: [] };
    if (first[does] < 0) first[does] = index;
  }
  if (run) addRun(found, run);
  if (first.delete >= 0) addAll(found.deleted, operandsOf(tokens.slice(first.delete + 1)));
  if (first.move >= 0) addAll(found.moved, moveSources(tokens.slice(first.move + 1)).map(word));
}

export function rawFindings(command: string): RawFindings {
  const text = bare(command);
  const found: RawFindings = { written: [], deleted: [], moved: [], entered: [] };
  for (const match of text.matchAll(REDIRECT)) {
    const target = word(match[1]!);
    if (!DISCARDED.test(target)) found.written.push(target);
  }
  for (const segment of text.split(SEGMENT_BREAK)) addSegment(found, segment);
  return {
    written: [...new Set(found.written)],
    deleted: [...new Set(found.deleted)],
    moved: [...new Set(found.moved)],
    entered: found.entered,
  };
}
