import path from 'node:path';
import { treeDirs, type Dirs } from './command-dirs.ts';
import { argumentWords, commandTree } from './command-tree.ts';
import { operandWords, programName, resolveCommandPath } from './commands.ts';
import { withoutHereData } from './here-text.ts';
import { withTempVariable } from './temp-dirs.ts';

const UNKNOWN_WORD = /\$|`/;
const UNKNOWN_START = /^[$`]/;
const UNKNOWN_PART = /\$\{[^}]*\}|\$\([^)]*\)|\$\w+|\$.|`[^`]*`|[$`].*/g;
const UNKNOWN_SEGMENT = 'spark-unknown';
const ABOVE_UNKNOWN = `/${UNKNOWN_SEGMENT}-parent`;
const HOME_START = /^(?:\$HOME|\$\{HOME\})(?=\/|$)/;
const WORKING_DIR_START = /^(?:\$PWD|\$\{PWD\})(?=\/|$)/;
const REDIRECT_OPERATOR = /(?:^|[^<>&\d])[&\d]?>>?\|?(?!&)/g;
const INPUT_OPERATOR = /(?:^|[^<])\d?<(?![<(&>])/g;
const REDIRECT_TARGET = /^\s*(?:"([^"]*)"|'([^']*)'|([^\s;&|<>()`]+))/;
const QUOTED_OR_ESCAPED = /\\[\s\S]|'[^']*'|"(?:[^"\\]|\\[\s\S])*"/g;
const DISCARDED = new Set(['/dev/null', '/dev/stdout', '/dev/stderr']);
const WRITERS = new Set(['touch', 'tee', 'rm', 'rmdir', 'unlink', 'mv', 'cp', 'truncate']);
const IN_PLACE = /^-(?:i|I)|^--in-place/;

function unquoted(script: string): string {
  return script.replace(QUOTED_OR_ESCAPED, (quoted) => ' '.repeat(quoted.length));
}

function sedFiles(args: readonly string[]): string[] {
  if (!args.some((arg) => IN_PLACE.test(arg))) return [];
  const scripted = args.some((arg) => arg === '-e' || arg === '-f');
  const words: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === '-e' || arg === '-f') {
      index += 1;
      continue;
    }
    const suffix = arg === '' && args[index - 1] === '-i';
    if (!arg.startsWith('-') && !suffix) words.push(arg);
  }
  return scripted ? words : words.slice(1);
}

interface ShortOptions {
  plain: string;
  valued: string;
}

const TARGET_DIRECTORY_PROGRAMS: ReadonlyMap<string, ShortOptions> = new Map([
  ['cp', { plain: 'abdfHilLnPpRrsTuvxZ', valued: 'S' }],
  ['mv', { plain: 'bfinTuvZ', valued: 'S' }],
  ['ln', { plain: 'bdFfiLnPrsTv', valued: 'S' }],
  ['install', { plain: 'bCcdpsTvZ', valued: 'gmoSD' }],
]);
const LAST_OPERAND_WRITERS = new Set(['cp', 'ln']);
const INSTALL_VALUED = 'gmoStD';
const INSTALL_LONG_VALUED = new Set([
  '--group',
  '--mode',
  '--owner',
  '--strip-program',
  '--suffix',
  '--target-directory',
]);
const INSTALL_LONG = new Set([
  ...INSTALL_LONG_VALUED,
  '--backup',
  '--compare',
  '--context',
  '--debug',
  '--directory',
  '--help',
  '--no-target-directory',
  '--preserve-context',
  '--preserve-timestamps',
  '--strip',
  '--verbose',
  '--version',
]);
const LONG_TARGET = '--target-directory';

interface TargetDirectory {
  dir: string;
  rest: string[];
  sure: boolean;
}

interface TargetFlag {
  dir: string;
  width: number;
  sure: boolean;
}

function shortTarget(arg: string, next: string | undefined, options: ShortOptions) {
  let sure = true;
  for (let index = 1; index < arg.length; index += 1) {
    const letter = arg[index]!;
    if (letter === 't') {
      const attached = arg.slice(index + 1);
      if (attached) return { dir: attached, width: 1, sure };
      return next === undefined ? null : { dir: next, width: 2, sure };
    }
    if (options.valued.includes(letter)) return null;
    if (!options.plain.includes(letter)) sure = false;
  }
  return null;
}

function targetFlag(
  arg: string,
  next: string | undefined,
  options: ShortOptions,
): TargetFlag | null {
  if (arg.startsWith(`${LONG_TARGET}=`)) {
    return { dir: arg.slice(LONG_TARGET.length + 1), width: 1, sure: true };
  }
  if (arg === LONG_TARGET) return next === undefined ? null : { dir: next, width: 2, sure: true };
  if (!arg.startsWith('-') || arg.startsWith('--')) return null;
  return shortTarget(arg, next, options);
}

function targetDirectory(args: readonly string[], options: ShortOptions): TargetDirectory | null {
  let found: TargetFlag | null = null;
  let sure = true;
  const rest: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--') {
      rest.push(...args.slice(index));
      break;
    }
    const flag = targetFlag(args[index]!, args[index + 1], options);
    if (!flag) {
      rest.push(args[index]!);
      continue;
    }
    found = flag;
    sure &&= flag.sure;
    index += flag.width - 1;
  }
  return found === null ? null : { dir: found.dir, rest, sure };
}

function withTarget(name: string, target: TargetDirectory): string[] {
  const named = operandWords(target.rest);
  if (name === 'mv') return [target.dir, ...named];
  return target.sure ? [target.dir] : [target.dir, ...named.slice(-1)];
}

function directoryMode(args: readonly string[], options: ShortOptions): boolean {
  return args.some((arg) => arg === '--directory' || clusterHas(arg, 'd', options));
}

function clusterHas(arg: string, letter: string, options: ShortOptions): boolean {
  if (!/^-[^-]/.test(arg)) return false;
  for (const flag of arg.slice(1)) {
    if (flag === letter) return true;
    if (options.valued.includes(flag)) return false;
  }
  return false;
}

interface InstallArgs {
  operands: string[];
  roots: string[];
  unknown: boolean;
}

function installCluster(arg: string, next: string | undefined, found: InstallArgs): number {
  for (let index = 1; index < arg.length; index += 1) {
    const letter = arg[index]!;
    if (!INSTALL_VALUED.includes(letter)) continue;
    const attached = arg.slice(index + 1);
    const value = attached || next;
    if (letter === 'D' && value !== undefined) found.roots.push(value);
    return attached ? 0 : 1;
  }
  return 0;
}

function installLong(arg: string, found: InstallArgs): number {
  const [option, value] = arg.split(/=(.*)/s);
  if (!INSTALL_LONG.has(option!)) found.unknown = true;
  return value === undefined && INSTALL_LONG_VALUED.has(option!) ? 1 : 0;
}

function installArgs(args: readonly string[]): InstallArgs {
  const found: InstallArgs = { operands: [], roots: [], unknown: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === '--') {
      found.operands.push(...args.slice(index + 1));
      break;
    }
    if (arg.startsWith('--')) index += installLong(arg, found);
    else if (arg.startsWith('-') && arg !== '-')
      index += installCluster(arg, args[index + 1], found);
    else found.operands.push(arg);
  }
  return found;
}

export function installWords(args: readonly string[]): string[] {
  const options = TARGET_DIRECTORY_PROGRAMS.get('install')!;
  const found = installArgs(args);
  if (found.unknown) return [...found.operands, ...found.roots, ABOVE_UNKNOWN];
  const target = targetDirectory(args, options);
  if (target) return [...withTarget('install', target), ...found.roots];
  if (directoryMode(args, options)) return [...found.operands, ...found.roots];
  return [...found.operands.slice(-1), ...found.roots];
}

function programWords(program: readonly string[]): string[] {
  const name = programName(program);
  const args = program.slice(1);
  if (name === 'sed') return sedFiles(args);
  const options = TARGET_DIRECTORY_PROGRAMS.get(name);
  if (name === 'install') return installWords(args);
  const target = options ? targetDirectory(args, options) : null;
  if (target) return withTarget(name, target);
  if (LAST_OPERAND_WRITERS.has(name)) return operandWords(args).slice(-1);
  if (WRITERS.has(name)) return operandWords(args);
  return [];
}

export function nestedScripts(command: string): string[] {
  return [...new Set(commandTree(command).scripts)];
}

function scripts(command: string): string[] {
  return [command, ...nestedScripts(command)].map(withoutHereData);
}

function operatorWords(script: string, operator: RegExp): string[] {
  const words: string[] = [];
  for (const match of unquoted(script).matchAll(operator)) {
    const target = REDIRECT_TARGET.exec(script.slice(match.index + match[0].length));
    if (target) words.push(target[1] ?? target[2] ?? target[3]!);
  }
  return words;
}

function redirectWords(script: string): string[] {
  return operatorWords(script, REDIRECT_OPERATOR).filter((word) => !DISCARDED.has(word));
}

function operatorTargets(command: string, operator: RegExp): Set<string> {
  return new Set(scripts(command).flatMap((script) => operatorWords(script, operator)));
}

export function redirectTargets(command: string): Set<string> {
  return operatorTargets(command, REDIRECT_OPERATOR);
}

export function inputTargets(command: string): Set<string> {
  return operatorTargets(command, INPUT_OPERATOR);
}

export interface SitedWord {
  word: string;
  dirs: Dirs;
}

interface ReadWords {
  words: SitedWord[];
  moved: SitedWord[];
  unread: boolean;
}

export function sitedIn(words: readonly string[], dirs: Dirs): SitedWord[] {
  return words.map((word) => ({ word, dirs }));
}

function readWords(written: string, cwd: string, home: string): ReadWords {
  const command = withoutHereData(written);
  const tree = commandTree(command);
  const dirs = treeDirs(tree, cwd, home);
  const programs = tree.commands.map((program) => ({
    args: argumentWords(tree, program),
    dirs: dirs.of(program),
  }));
  const targeted = new Map<string, Dirs[]>();
  for (const program of tree.commands) {
    for (const index of tree.redirected.get(program) ?? []) {
      const word = program[index];
      if (word !== undefined) targeted.set(word, [...(targeted.get(word) ?? []), dirs.of(program)]);
    }
  }
  const redirected = unique(scripts(command).flatMap(redirectWords)).flatMap((word) =>
    [...new Set(targeted.get(word) ?? [dirs.all])].map((sited) => ({ word, dirs: sited })),
  );
  return {
    words: [
      ...redirected,
      ...programs.flatMap((program) => sitedIn(programWords(program.args), program.dirs)),
    ].map(({ word, dirs: sited }) => ({ word: withTempVariable(word), dirs: sited })),
    moved: programs.flatMap(({ args, dirs: sited }) =>
      programName(args) === 'mv' ? sitedIn(moveSources(args.slice(1)), sited) : [],
    ),
    unread: tree.opaque,
  };
}

export function moveSources(args: readonly string[]): string[] {
  const target = targetDirectory(args, TARGET_DIRECTORY_PROGRAMS.get('mv')!);
  return target ? operandWords(target.rest) : operandWords(args).slice(0, -1);
}

export function movedAway(written: string, cwd: string, home: string): string[] {
  return placedMoves(readWords(written, cwd, home).moved, home);
}

export function workingDirWord(word: string): string {
  return word.replace(WORKING_DIR_START, '.');
}

export function placedMoves(moved: readonly SitedWord[], home: string): string[] {
  const placed = moved
    .map(({ word, dirs }) => ({ word: workingDirWord(homeWord(word)), dirs }))
    .filter(({ word }) => !UNKNOWN_WORD.test(word));
  return unique(placed.flatMap((sited) => resolvedAt(sited, home)));
}

function anchored(word: string): boolean {
  return word.startsWith('/') || word === '~' || word.startsWith('~/');
}

function unique(targets: readonly string[]): string[] {
  return [...new Set(targets)];
}

function resolvedAt({ word, dirs }: SitedWord, home: string): string[] {
  if (anchored(word)) return [resolveCommandPath(word, '/', home)];
  return dirs.known.map((dir) => resolveCommandPath(word, dir, home));
}

function unplaced(sited: readonly SitedWord[]): boolean {
  return sited.some(({ word, dirs }) => dirs.unknown && !anchored(word));
}

export function overflowed(sited: readonly SitedWord[]): boolean {
  return sited.some(({ word, dirs }) => dirs.overflowed && !anchored(homeWord(word)));
}

export function writeTargets(written: string, cwd: string, home: string): string[] | null {
  const read = readWords(written, cwd, home);
  if (read.unread || unplaced(read.words)) return null;
  if (read.words.some(({ word }) => UNKNOWN_WORD.test(word))) return null;
  return unique(read.words.flatMap((sited) => resolvedAt(sited, home)));
}

export interface PlacedWords {
  known: string[];
  byLiteralPart: string[];
  unplaced: boolean;
  unknown: boolean;
  overflowed: boolean;
}

interface PlacedWrites extends PlacedWords {
  unread: boolean;
}

export function placedWords(written: readonly SitedWord[], home: string): PlacedWords {
  const words = written.map(({ word, dirs }) => ({ word: homeWord(withTempVariable(word)), dirs }));
  const known = words.filter(({ word }) => !UNKNOWN_WORD.test(word));
  const unknown = words.filter(({ word }) => UNKNOWN_WORD.test(word));
  const placed = unknown.flatMap(({ word, dirs }) => sitedIn(placedWord(word), dirs));
  return {
    known: unique(known.flatMap((sited) => resolvedAt(sited, home))),
    byLiteralPart: unique(placed.flatMap((sited) => resolvedAt(sited, home))),
    unplaced: unplaced([...known, ...placed]),
    unknown: unknown.length > 0,
    overflowed: overflowed(words),
  };
}

export function placedWriteTargets(written: string, cwd: string, home: string): PlacedWrites {
  const read = readWords(written, cwd, home);
  const placed = placedWords(read.words, home);
  return {
    ...placed,
    overflowed: placed.overflowed || overflowed(read.moved),
    unread: read.unread,
  };
}

export function homeWord(word: string): string {
  return word.replace(HOME_START, '~');
}

function climbsAboveStart(placed: string): boolean {
  const slash = placed.indexOf('/');
  if (slash < 0) return false;
  const rest = path.posix.normalize(placed.slice(slash + 1));
  return rest === '..' || rest.startsWith('../');
}

function placedWord(word: string): string[] {
  const placed = word.replace(UNKNOWN_PART, UNKNOWN_SEGMENT);
  if (!UNKNOWN_START.test(word)) return [placed];
  return climbsAboveStart(placed) ? [ABOVE_UNKNOWN] : [];
}

export function placedPaths(words: readonly string[], dirs: Dirs, home: string): string[] {
  const sited = sitedIn(words.map(homeWord).flatMap(placedWord), dirs);
  const placed = sited.flatMap((word) => resolvedAt(word, home));
  return unique(unplaced(sited) ? [...placed, ABOVE_UNKNOWN] : placed);
}
