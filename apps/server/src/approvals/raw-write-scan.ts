import { programBase } from './commands.ts';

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
const TARGET_DIRECTORY = /^(?:-[a-zA-Z]*t|--target-directory)/;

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

function effect(tokens: readonly string[], index: number): Effect | null {
  const name = programBase(tokens[index]!);
  const rest = tokens.slice(index + 1);
  if (name === 'worktree') {
    if (rest[0] === 'add') return 'write';
    return rest[0] === 'remove' ? 'delete' : null;
  }
  if (name === 'sed') return rest.some((token) => IN_PLACE.test(token)) ? 'write' : null;
  if (name === 'find') return rest.includes('-delete') ? 'delete' : null;
  if (name === 'mv') return 'move';
  if (DELETE_PROGRAMS.has(name)) return 'delete';
  return WRITE_PROGRAMS.has(name) ? 'write' : null;
}

function movedOperands(rest: readonly string[]): string[] {
  const all = rest.flatMap(operand);
  return rest.some((token) => TARGET_DIRECTORY.test(token)) ? all : all.slice(0, -1);
}

function addSegment(found: RawFindings, segment: string): void {
  const tokens = segment
    .replace(REDIRECT, ' ')
    .replace(INPUT, ' ')
    .split(/\s+/)
    .filter((token) => token !== '' && !/[<>]/.test(token));
  const first = tokens.findIndex((_token, index) => effect(tokens, index) !== null);
  if (first < 0) return;
  const rest = tokens.slice(first + 1);
  const does = effect(tokens, first)!;
  if (does === 'delete') found.deleted.push(...rest.flatMap(operand));
  else found.written.push(...rest.flatMap(operand));
  if (does === 'move') found.moved.push(...movedOperands(rest));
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
