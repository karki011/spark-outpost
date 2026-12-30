import { programBase } from './commands.ts';
import { moveSources } from './write-targets.ts';

const QUOTING = /["'\\]/g;
const OPENERS = /[`(]/g;
const CONTINUED_LINE = /\\\n/g;
const REDIRECT = /(?<![<>&])[&\d]?>>?\|?[ \t]*([^\s;&|<>]+)/g;
const INPUT = /<[ \t]*([^\s;&|<>]+)/g;
const IN_PLACE = /^-(?:i|I)|^--in-place/;
const SEGMENT_BREAK = /[;|&\n]+/;
const SUBSTITUTED = '$_';
const DISCARDED = /^\/dev\/(?:null|tty|std\w+|fd\/\d+)$/;
const WRITE_PROGRAMS = new Set(['touch', 'tee', 'cp', 'truncate', 'ln', 'install']);
const DELETE_PROGRAMS = new Set(['rm', 'rmdir', 'unlink', 'shred', 'srm', 'trash']);

export interface RawFindings {
  written: string[];
  deleted: string[];
  moved: string[];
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
  if (name === 'worktree') {
    const next = tokens[index + 1];
    if (next === 'add') return 'write';
    return next === 'remove' ? 'delete' : null;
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

function addRun(found: RawFindings, run: Run): void {
  const words = run.tokens.flatMap(operand);
  addAll(run.effect === 'delete' ? found.deleted : found.written, words);
  if (run.effect === 'move') addAll(found.moved, moveSources(run.tokens).map(word));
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
  let run: Run | null = null;
  for (let index = 0; index < tokens.length; index++) {
    const does = effect(tokens, index, flags);
    if (does === null) {
      run?.tokens.push(tokens[index]!);
      continue;
    }
    if (run) addRun(found, run);
    run = { effect: does, tokens: [] };
  }
  if (run) addRun(found, run);
}

export function rawFindings(command: string): RawFindings {
  const text = bare(command);
  const found: RawFindings = { written: [], deleted: [], moved: [] };
  for (const match of text.matchAll(REDIRECT)) {
    const target = word(match[1]!);
    if (!DISCARDED.test(target)) found.written.push(target);
  }
  for (const segment of text.split(SEGMENT_BREAK)) addSegment(found, segment);
  return {
    written: [...new Set(found.written)],
    deleted: [...new Set(found.deleted)],
    moved: [...new Set(found.moved)],
  };
}
