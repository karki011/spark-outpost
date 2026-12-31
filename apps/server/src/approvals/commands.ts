import { gatePaths as path, gateRelative, toGatePath } from './gate-path.ts';

const CONTROL_OPERATORS = /[;&|\n]|\$\(|`|[<>]/;
const SEPARATORS = new Set([';', '&', '|', '\n']);
const REDIRECTS = new Set(['<', '>']);
const FD_NUMBER = /^\d+$/;
const WRAPPER_VALUE_FLAGS = new Map<string, ReadonlySet<string>>([
  [
    'sudo',
    new Set(['-u', '-g', '-C', '-D', '-h', '-p', '-r', '-t', '-U', '--user', '--group', '--chdir']),
  ],
  ['doas', new Set(['-u', '-C'])],
  ['command', new Set()],
  ['repeat', new Set()],
  ['builtin', new Set()],
  ['exec', new Set(['-a'])],
  ['nohup', new Set()],
  ['time', new Set()],
  ['env', new Set(['-u', '-C', '--unset', '--chdir'])],
  ['nice', new Set(['-n', '--adjustment'])],
  ['ionice', new Set(['-c', '-n', '--class', '--classdata'])],
  ['timeout', new Set(['-s', '-k', '--signal', '--kill-after'])],
  ['stdbuf', new Set(['-i', '-o', '-e', '--input', '--output', '--error'])],
  ['caffeinate', new Set(['-t', '-w'])],
  ['xargs', new Set(['-I', '-n', '-P', '-L', '-s', '-d', '-E', '-a', '--max-args', '--max-procs'])],
]);
const WRAPPER_OPERANDS = new Map([
  ['timeout', 1],
  ['repeat', 1],
]);
const ENV_SPLIT = /^(?:-S|--split-string)/;
export const COMMAND_WRAPPERS: ReadonlySet<string> = new Set(WRAPPER_VALUE_FLAGS.keys());
const SUBSTITUTION = '$(';
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const SHELL_KEYWORDS = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', '{']);

export function normalizeCommand(command: string): string {
  return command.trim().replace(/\s+/g, ' ');
}

export function hasControlOperators(command: string): boolean {
  return CONTROL_OPERATORS.test(command);
}

function isRedirectAmpersand(command: string, index: number): boolean {
  const before = command[index - 1];
  return before === '>' || before === '<' || command[index + 1] === '>';
}

export type StdinFrom = 'pipe' | 'group' | null;

export interface SimpleCommand {
  tokens: string[];
  stdin: StdinFrom;
  fragment: boolean;
  redirected: number[];
  chained: boolean;
  afterOr: boolean;
}

function joinContinuedLines(command: string): string {
  let joined = '';
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < command.length; index++) {
    const char = command[index]!;
    if (quote !== "'" && char === '\\' && index + 1 < command.length) {
      const next = command[++index]!;
      if (next !== '\n') joined += char + next;
      continue;
    }
    if (char === quote) quote = null;
    else if (quote === null && (char === '"' || char === "'")) quote = char;
    joined += char;
  }
  return joined;
}

export function splitCommandLine(command: string): SimpleCommand[] {
  command = joinContinuedLines(command);
  const commands: SimpleCommand[] = [];
  let tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let started = false;
  let inBackticks = false;
  let piped: StdinFrom = null;
  let closedGroup = false;
  let fragment = false;
  let redirected: number[] = [];
  let awaitsTarget = false;
  let joined = false;
  let grouped = false;
  let depth = 0;
  let commented = false;
  let alternated = false;
  const endToken = () => {
    if (started) {
      if (awaitsTarget) redirected.push(tokens.length);
      tokens.push(current);
      awaitsTarget = false;
    }
    current = '';
    started = false;
  };
  const endCommand = () => {
    endToken();
    let prefix = 0;
    while (redirected.includes(prefix)) prefix++;
    if (prefix > 0 && prefix < tokens.length) {
      const count = tokens.length;
      tokens = [...tokens.slice(prefix), ...tokens.slice(0, prefix)];
      redirected = redirected.map((index) =>
        index < prefix ? count - prefix + index : index - prefix,
      );
    }
    if (tokens.length > 0) {
      const chained = joined && !grouped && depth === 0 && !commented;
      commands.push({ tokens, stdin: piped, fragment, redirected, chained, afterOr: alternated });
      joined = false;
      grouped = false;
      piped = null;
      closedGroup = false;
      fragment = false;
    }
    tokens = [];
    redirected = [];
    awaitsTarget = false;
  };
  for (let index = 0; index < command.length; index++) {
    const char = command[index]!;
    if (quote) {
      if (char === quote) quote = null;
      else if (char === '\\' && quote === '"' && index + 1 < command.length) {
        current += command[++index];
      } else current += char;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (char === '\\' && index + 1 < command.length) {
      current += command[++index];
      started = true;
    } else if (char === '`' || (char === '$' && command[index + 1] === '(')) {
      const opens = char === '$' || !inBackticks;
      if (char === '`') inBackticks = !inBackticks;
      else index++;
      if (opens) {
        current += SUBSTITUTION;
        started = true;
      }
      endCommand();
      closedGroup = !opens;
      fragment = !opens;
      joined = false;
      grouped ||= !opens;
      depth = Math.max(0, depth + (opens ? 1 : -1));
    } else if (char === '&' && isRedirectAmpersand(command, index)) {
      endToken();
    } else if (char === '|') {
      endCommand();
      fragment = false;
      joined = false;
      if (command[index + 1] === '|') {
        index++;
        piped = null;
        alternated = true;
      } else piped = closedGroup ? 'group' : 'pipe';
    } else if (SEPARATORS.has(char) || char === '(' || char === ')') {
      endCommand();
      closedGroup = char === ')';
      fragment = char === ')';
      grouped ||= char === ')';
      if (char === '(') depth++;
      if (char === ')') depth = Math.max(0, depth - 1);
      if (char === '\n') commented = false;
      joined = char === '&' && command[index + 1] === '&';
      if (joined) index++;
      else if (SEPARATORS.has(char)) alternated = false;
    } else if (REDIRECTS.has(char)) {
      if (started && !awaitsTarget && FD_NUMBER.test(current)) redirected.push(tokens.length);
      endToken();
      awaitsTarget = true;
      if (char === '>' && command[index + 1] === '|') index++;
    } else if (/\s/.test(char)) {
      endToken();
    } else {
      commented ||= char === '#' && !started;
      current += char;
      started = true;
    }
  }
  endCommand();
  return commands;
}

export function splitSimpleCommands(command: string): string[][] {
  return splitCommandLine(command).map((simple) => simple.tokens);
}

export function programName(program: readonly string[]): string {
  return programBase(program[0] ?? '');
}

export interface Unwrapped {
  program: string[];
  wrappers: string[];
  splitsString: boolean;
  directories: string[];
}

export function operandWords(args: readonly string[]): string[] {
  const end = args.indexOf('--');
  const options = end < 0 ? args : args.slice(0, end);
  const named = options.filter((arg) => !arg.startsWith('-'));
  return end < 0 ? named : [...named, ...args.slice(end + 1)];
}

export function unwrapCommand(tokens: readonly string[]): Unwrapped {
  const wrappers: string[] = [];
  let splitsString = false;
  const directories: string[] = [];
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index]!;
    const wrapper = programBase(token);
    const valueFlags = WRAPPER_VALUE_FLAGS.get(wrapper);
    if (ASSIGNMENT.test(token) || SHELL_KEYWORDS.has(token)) {
      index++;
      continue;
    }
    if (token === 'function' && tokens[index + 2] === '{') {
      index += 2;
      continue;
    }
    if (!valueFlags) break;
    wrappers.push(wrapper);
    index++;
    while (index < tokens.length && tokens[index]!.startsWith('-')) {
      const flag = tokens[index]!;
      if (wrapper === 'env' && ENV_SPLIT.test(flag)) splitsString = true;
      const dirFlag = wrapper === 'env' ? '-C' : wrapper === 'sudo' ? '-D' : null;
      if (dirFlag && (flag === '--chdir' || flag === dirFlag))
        directories.push(tokens[index + 1] ?? '');
      else if (dirFlag && flag.startsWith('--chdir=')) directories.push(flag.slice(8));
      else if (dirFlag && flag.startsWith(dirFlag)) directories.push(flag.slice(2));
      index += valueFlags.has(flag) ? 2 : 1;
    }
    index += WRAPPER_OPERANDS.get(wrapper) ?? 0;
  }
  return { program: tokens.slice(index), wrappers, splitsString, directories };
}

export function programTokens(tokens: readonly string[]): string[] {
  return unwrapCommand(tokens).program;
}

export function resolveCommandPath(word: string, cwd: string, home: string): string {
  const written = toGatePath(word);
  const expanded =
    written === '~' || written.startsWith('~/')
      ? path.join(toGatePath(home), written.slice(1))
      : written;
  const staticPart = expanded.split(/[*?[{]/)[0] ?? '';
  const base = staticPart === '' ? '.' : staticPart;
  return path.resolve(toGatePath(cwd), base);
}

export function allowlistCovers(allowlist: readonly string[], command: string): boolean {
  const normalized = normalizeCommand(command);
  return allowlist.some((entry) => {
    const allowed = normalizeCommand(entry);
    if (allowed === '' || hasControlOperators(allowed)) return false;
    if (normalized === allowed) return true;
    return normalized.startsWith(`${allowed} `) && !hasControlOperators(normalized);
  });
}

export function programBase(word: string): string {
  return path.basename(gateRelative(word));
}
