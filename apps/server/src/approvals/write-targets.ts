import path from 'node:path';
import { commandTree, SHELLS } from './command-tree.ts';
import { programName, programTokens, resolveCommandPath, splitCommandLine } from './commands.ts';
import { hereScripts, withoutHereData } from './here-text.ts';
import { withTempVariable } from './temp-dirs.ts';

const UNKNOWN_WORD = /\$|`/;
const UNKNOWN_START = /^[$`]/;
const UNKNOWN_PART = /\$\{[^}]*\}|\$\([^)]*\)|\$\w+|\$.|`[^`]*`|[$`].*/g;
const UNKNOWN_SEGMENT = 'spark-unknown';
const ABOVE_UNKNOWN = `/${UNKNOWN_SEGMENT}-parent`;
const HOME_START = /^(?:\$HOME|\$\{HOME\})(?=\/|$)/;
const REDIRECT_OPERATOR = /(?:^|[^<>&\d])\d?>>?(?!&)/g;
const INPUT_OPERATOR = /(?:^|[^<])\d?<(?![<(&>])/g;
const REDIRECT_TARGET = /^\s*(?:"([^"]*)"|'([^']*)'|([^\s;&|<>()]+))/;
const INPUT = /<\s*([^\s;&|<>()]+)/g;
const QUOTED_OR_ESCAPED = /\\[\s\S]|'[^']*'|"(?:[^"\\]|\\[\s\S])*"/g;
const DISCARDED = new Set(['/dev/null', '/dev/stdout', '/dev/stderr']);
const WRITERS = new Set(['touch', 'tee', 'rm', 'rmdir', 'unlink', 'mv', 'cp', 'truncate']);
const IN_PLACE = /^-(?:i|I)|^--in-place/;

function unquoted(script: string): string {
  return script.replace(QUOTED_OR_ESCAPED, (quoted) => ' '.repeat(quoted.length));
}

function inputWords(script: string): Set<string> {
  return new Set([...unquoted(script).matchAll(INPUT)].map((match) => match[1]!));
}

function operands(args: readonly string[]): string[] {
  return args.filter((arg) => !arg.startsWith('-'));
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
  const named = operands(target.rest);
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
  if (LAST_OPERAND_WRITERS.has(name)) return operands(args).slice(-1);
  if (WRITERS.has(name)) return operands(args);
  return [];
}

const SCRIPT_FLAG = /^-[a-z]*c[a-z]*$/;
const MAX_LOOSE_DEPTH = 3;

function scriptOf(program: readonly string[]): string | undefined {
  if (!SHELLS.has(programName(program))) return undefined;
  const flag = program.findIndex((token, index) => index > 0 && SCRIPT_FLAG.test(token));
  return flag > 0 ? program[flag + 1] : undefined;
}

function looseCommands(script: string, depth = 0): string[][] {
  if (depth > MAX_LOOSE_DEPTH) return [];
  return splitCommandLine(script).flatMap(({ tokens, redirected }) => {
    const program = programTokens(tokens.filter((_token, index) => !redirected.includes(index)));
    if (program.length === 0) return [];
    const nested = scriptOf(program);
    return [program, ...(nested === undefined ? [] : looseCommands(nested, depth + 1))];
  });
}

function readCommands(command: string): { commands: string[][]; unread: boolean } {
  const tree = commandTree(command);
  if (!tree.opaque) return { commands: tree.commands, unread: false };
  return { commands: [...tree.commands, ...looseCommands(command)], unread: true };
}

function quotedWord(word: string): string {
  return `'${word.replaceAll("'", `'\\''`)}'`;
}

export function unreadCommandTexts(command: string): string[] {
  if (!commandTree(command).opaque) return [];
  return looseCommands(command).map((program) => program.map(quotedWord).join(' '));
}

export function nestedScripts(command: string): string[] {
  const nested = readCommands(command).commands.flatMap((program) => scriptOf(program) ?? []);
  return [...new Set(nested)];
}

function scripts(command: string): string[] {
  return [command, ...nestedScripts(command).map(withoutHereData)];
}

function hereTextScripts(written: string): string[] {
  return [written, ...nestedScripts(written)].flatMap(hereScripts);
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

interface ReadWords {
  words: string[];
  unread: boolean;
}

function ownWords(written: string): ReadWords {
  const command = withoutHereData(written);
  const { commands, unread } = readCommands(command);
  const all = scripts(command);
  const inputs = new Set(all.flatMap((script) => [...inputWords(script)]));
  const words = [
    ...all.flatMap(redirectWords),
    ...commands.flatMap(programWords).filter((word) => !inputs.has(word)),
  ].map(withTempVariable);
  return { words, unread };
}

function readWords(written: string): ReadWords {
  const read = [written, ...hereTextScripts(written)].map(ownWords);
  return { words: read.flatMap((own) => own.words), unread: read.some((own) => own.unread) };
}

function writeWords(written: string): string[] | null {
  const read = readWords(written);
  return read.unread ? null : read.words;
}

export function movedAway(written: string, cwd: string, home: string): string[] {
  const moved = readCommands(withoutHereData(written)).commands.flatMap((program) => {
    if (programName(program) !== 'mv') return [];
    const args = program.slice(1);
    const target = targetDirectory(args, TARGET_DIRECTORY_PROGRAMS.get('mv')!);
    return target ? operands(target.rest) : operands(args).slice(0, -1);
  });
  const placed = moved.map(homeWord).filter((word) => !UNKNOWN_WORD.test(word));
  return resolvedAll(placed, cwd, home);
}

function resolvedAll(words: readonly string[], cwd: string, home: string): string[] {
  return [...new Set(words.map((word) => resolveCommandPath(word, cwd, home)))];
}

export function writeTargets(written: string, cwd: string, home: string): string[] | null {
  const words = writeWords(written);
  if (words === null || words.some((word) => UNKNOWN_WORD.test(word))) return null;
  return resolvedAll(words, cwd, home);
}

interface PlacedWrites {
  known: string[];
  byLiteralPart: string[];
  unread: boolean;
}

export function placedWriteTargets(written: string, cwd: string, home: string): PlacedWrites {
  const read = readWords(written);
  const words = read.words.map(homeWord);
  const known = words.filter((word) => !UNKNOWN_WORD.test(word));
  const placed = words.filter((word) => UNKNOWN_WORD.test(word)).flatMap(placedWord);
  return {
    known: resolvedAll(known, cwd, home),
    byLiteralPart: resolvedAll(placed, cwd, home),
    unread: read.unread,
  };
}

function homeWord(word: string): string {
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

export function placedPaths(words: readonly string[], cwd: string, home: string): string[] {
  return resolvedAll(words.map(homeWord).flatMap(placedWord), cwd, home);
}
