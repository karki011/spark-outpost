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
const WRITE_PROGRAMS = new Set([
  'touch',
  'tee',
  'rm',
  'rmdir',
  'unlink',
  'mv',
  'cp',
  'truncate',
  'ln',
  'install',
]);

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

function writes(tokens: readonly string[], index: number): boolean {
  const name = programBase(tokens[index]!);
  if (name === 'worktree') return tokens[index + 1] === 'add';
  if (name === 'sed') return tokens.slice(index + 1).some((token) => IN_PLACE.test(token));
  return WRITE_PROGRAMS.has(name);
}

function segmentWords(segment: string): string[] {
  const tokens = segment
    .replace(REDIRECT, ' ')
    .replace(INPUT, ' ')
    .split(/\s+/)
    .filter((token) => token !== '' && !/[<>]/.test(token));
  const first = tokens.findIndex((_token, index) => writes(tokens, index));
  return first < 0 ? [] : tokens.slice(first + 1).flatMap(operand);
}

export function rawWriteWords(command: string): string[] {
  const text = bare(command);
  const redirected = [...text.matchAll(REDIRECT)]
    .map((match) => word(match[1]!))
    .filter((target) => !DISCARDED.test(target));
  return [...new Set([...redirected, ...text.split(SEGMENT_BREAK).flatMap(segmentWords)])];
}
