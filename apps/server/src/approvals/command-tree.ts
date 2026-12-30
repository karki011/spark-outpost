import { programName, resolveCommandPath, splitCommandLine, unwrapCommand } from './commands.ts';
import { hereScriptsApart } from './here-text.ts';
import { HEREDOC } from './inline-code.ts';
import { withTempVariable } from './temp-dirs.ts';
import { homeExpanded } from './word-shapes.ts';

export interface CommandTree {
  commands: string[][];
  literalFind?: Set<string[]>;
  opaque: boolean;
  fedByXargs: string[][];
  stdinFrom: Map<string[], string[] | null>;
  fragments: string[][];
  redirected: Map<string[], ReadonlySet<number>>;
  scripts: string[];
  scopeOf: Map<string[], number>;
  scopes: Scope[];
}

type Runner = 'child' | 'substitution' | 'caller';

interface Scope {
  parent: number;
  entered: number;
  runner: Runner;
}

const MAX_NESTING = 8;
const MAX_DIRS = 16;
const MAX_PLACED_SCRIPTS = 32;
export const SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
const DELETERS = new Set(['rm', 'rmdir', 'unlink', 'shred', 'srm', 'trash']);
const FIND_EXECS = new Set(['-exec', '-execdir', '-ok', '-okdir']);
const FIND_EXEC_ENDS = new Set([';', '+']);
const FIND_LEADING_OPTION = /^-(?:[HLP]|O\d*)$/;
const SHELL_SCRIPT_FLAG = /^-[a-z]*c[a-z]*$/;
const STDIN_SCRIPT_FLAG = /^-[a-z]*s[a-z]*$/;
const UNKNOWN_WORD = /\$|`/;

function hidesCommands(script: string): boolean {
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < script.length; index++) {
    const char = script[index]!;
    if (quote === "'") {
      if (char === "'") quote = null;
    } else if (char === '\\') {
      index++;
    } else if (quote === '"') {
      if (char === '"') quote = null;
      else if (char === '`' || (char === '$' && script[index + 1] === '(')) return true;
    } else if (char === '"' || char === "'") {
      quote = char;
    }
  }
  return quote !== null;
}

function quotedEnd(script: string, start: number, depth: number): number {
  if (depth > MAX_NESTING) return script.length;
  let index = start;
  while (index < script.length && script[index] !== '"') {
    if (script[index] === '\\') index += 2;
    else if (script.startsWith('$(', index))
      index = substitutionEnd(script, index + 2, depth + 1) + 1;
    else index += 1;
  }
  return index;
}

function substitutionEnd(script: string, start: number, nesting = 0): number {
  let depth = 0;
  let index = start;
  while (index < script.length) {
    const char = script[index]!;
    if (char === ')' && depth === 0) return index;
    if (char === '\\') index += 1;
    else if (char === "'") index = Math.max(script.indexOf("'", index + 1), index);
    else if (char === '"') index = quotedEnd(script, index + 1, nesting);
    else if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;
    index += 1;
  }
  return script.length;
}

function backtickEnd(script: string, start: number): number {
  let index = start;
  while (index < script.length && script[index] !== '`') index += script[index] === '\\' ? 2 : 1;
  return index;
}

const UNSURE_END = /\bcase\b|#|<<|\$'|\$\{[^}]*[()]/;
const QUOTE_CLOSES = /\)\s*"/g;

function widestEnd(script: string, start: number): number {
  const closers = [...script.slice(start).matchAll(QUOTE_CLOSES)];
  const last = closers.at(-1);
  return last ? start + last.index : script.length;
}

function hiddenEnd(script: string, start: number): number {
  const matched = substitutionEnd(script, start);
  const widest = Math.max(widestEnd(script, start), matched);
  return UNSURE_END.test(script.slice(start, widest)) ? widest : matched;
}

function withoutHereBodies(script: string): string {
  return script.replace(HEREDOC, (_match, _quote, _delimiter, rest: string) => ` ${rest}\n`);
}

function hiddenScripts(script: string): string[] {
  const hidden: string[] = [];
  let quoted = false;
  for (let index = 0; index < script.length; index++) {
    const char = script[index]!;
    if (char === '\\') index += 1;
    else if (char === '"') quoted = !quoted;
    else if (!quoted && char === "'") index = Math.max(script.indexOf("'", index + 1), index);
    else if (quoted && (char === '`' || script.startsWith('$(', index))) {
      const start = index + (char === '`' ? 1 : 2);
      const end = char === '`' ? backtickEnd(script, start) : hiddenEnd(script, start);
      hidden.push(withoutHereBodies(script.slice(start, end)));
      index = end;
    }
  }
  return hidden;
}

export function findRoots(args: readonly string[]): string[] {
  let index = 0;
  while (index < args.length && FIND_LEADING_OPTION.test(args[index]!)) index++;
  const roots: string[] = [];
  for (; index < args.length; index++) {
    const arg = args[index]!;
    if (arg.startsWith('-') || arg === '(' || arg === '!') break;
    roots.push(arg);
  }
  return roots.length > 0 ? roots : ['.'];
}

export function findExecs(args: readonly string[]): string[][] {
  const roots = findRoots(args);
  return findActions(args).map(({ argv }) =>
    argv.flatMap((arg) =>
      arg.includes('{}') ? roots.map((root) => arg.replaceAll('{}', root)) : [arg],
    ),
  );
}

export function findActions(args: readonly string[]) {
  const execs: { argv: string[]; dynamicDirectory: boolean }[] = [];
  for (let index = 0; index < args.length; index++) {
    if (!FIND_EXECS.has(args[index]!)) continue;
    const end = args.findIndex((arg, at) => at > index && FIND_EXEC_ENDS.has(arg));
    const stop = end === -1 ? args.length : end;
    const exec = args.slice(index + 1, stop);
    execs.push({ argv: exec, dynamicDirectory: args[index]!.endsWith('dir') });
    index = stop;
  }
  return execs;
}

function addShell(
  tree: CommandTree,
  program: readonly string[],
  depth: number,
  scope: number,
): void {
  const flag = program.findIndex((token, index) => index > 0 && SHELL_SCRIPT_FLAG.test(token));
  if (flag > 0) {
    const script = program[flag + 1];
    if (script === undefined) tree.opaque = true;
    else addScript(tree, script, depth + 1, ownScope(tree, scope, 'child'));
    return;
  }
  const readsStdin = program.some((token, index) => index > 0 && STDIN_SCRIPT_FLAG.test(token));
  if (readsStdin || program.slice(1).every((token) => token.startsWith('-'))) tree.opaque = true;
}

function addCommand(
  tree: CommandTree,
  tokens: readonly string[],
  depth: number,
  scope: number,
  redirected: readonly number[] = [],
): string[] | null {
  if (depth > MAX_NESTING) {
    tree.opaque = true;
    return null;
  }
  const { program, wrappers, splitsString } = unwrapCommand(tokens);
  if (splitsString) tree.opaque = true;
  const name = programName(program);
  if (name === '') return null;
  tree.commands.push(program);
  tree.scopeOf.set(program, scope);
  const unwrapped = tokens.length - program.length;
  tree.redirected.set(program, new Set(redirected.map((index) => index - unwrapped)));
  if (wrappers.includes('xargs')) tree.fedByXargs.push(program);
  if (UNKNOWN_WORD.test(program[0]!)) tree.opaque = true;
  const runsCode = DELETERS.has(name) || SHELLS.has(name) || name === 'eval';
  if (wrappers.includes('xargs') && runsCode) tree.opaque = true;
  if (SHELLS.has(name)) addShell(tree, program, depth, scope);
  else if (name === 'eval') addScript(tree, program.slice(1).join(' '), depth + 1, scope);
  else if (name === 'find') {
    if (tree.literalFind) {
      const start = tree.commands.length;
      for (const action of findActions(program.slice(1))) {
        addCommand(tree, action.argv, depth + 1, scope);
      }
      for (const nested of tree.commands.slice(start)) tree.literalFind.add(nested);
    } else {
      for (const exec of findExecs(program.slice(1))) addCommand(tree, exec, depth + 1, scope);
    }
  }
  return program;
}

function ownScope(tree: CommandTree, parent: number, runner: Runner): number {
  const entered = runner === 'substitution' ? Infinity : tree.commands.length;
  return tree.scopes.push({ parent, entered, runner }) - 1;
}

function fedRunner(receiver: readonly string[] | undefined): Runner {
  return receiver && SHELLS.has(programName(unwrapCommand(receiver).program)) ? 'child' : 'caller';
}

function addScript(tree: CommandTree, script: string, depth: number, scope: number): void {
  if (depth > 0) tree.scripts.push(script);
  if (depth > MAX_NESTING) {
    tree.opaque = true;
    return;
  }
  const here = hereScriptsApart(script);
  if (hidesCommands(here.rest)) {
    tree.opaque = true;
    for (const hidden of hiddenScripts(here.rest)) {
      addScript(tree, hidden, depth + 1, ownScope(tree, scope, 'substitution'));
    }
  }
  const lines = splitCommandLine(here.rest);
  const placed = here.scripts.length <= MAX_PLACED_SCRIPTS;
  const fed = new Map<number, string[]>();
  for (const { script: text, before } of here.scripts) {
    const after = placed ? Math.min(splitCommandLine(before).length, lines.length) : lines.length;
    const given = fed.get(after) ?? [];
    given.push(text);
    fed.set(after, given);
  }
  const enterFed = (after: number) => {
    const runner = placed ? fedRunner(lines[after - 1]?.tokens) : 'caller';
    for (const text of fed.get(after) ?? []) {
      addScript(tree, text, depth + 1, ownScope(tree, scope, runner));
    }
  };
  enterFed(0);
  let previous: string[] | null = null;
  lines.forEach(({ tokens, stdin, fragment, redirected }, index) => {
    const program = addCommand(tree, tokens, depth, scope, redirected);
    if (program && stdin) tree.stdinFrom.set(program, stdin === 'pipe' ? previous : null);
    if (program && fragment) tree.fragments.push(program);
    previous = program;
    enterFed(index + 1);
  });
}

export function commandTree(command: string, literalFind?: Set<string[]>): CommandTree {
  const tree: CommandTree = {
    commands: [],
    ...(literalFind ? { literalFind } : {}),
    opaque: false,
    fedByXargs: [],
    stdinFrom: new Map(),
    fragments: [],
    redirected: new Map(),
    scripts: [],
    scopeOf: new Map(),
    scopes: [{ parent: -1, entered: 0, runner: 'child' }],
  };
  addScript(tree, command, 0, 0);
  return tree;
}

export function argumentWords(tree: CommandTree, program: string[]): string[] {
  const redirected = tree.redirected.get(program);
  return redirected ? program.filter((_word, index) => !redirected.has(index)) : program;
}

export function treeWords(tree: CommandTree): string[] {
  return tree.commands.flat();
}

function deletedWords(program: readonly string[]): string[] {
  const name = programName(program);
  const args = program.slice(1);
  if (DELETERS.has(name)) return args.filter((arg) => !arg.startsWith('-'));
  if (name === 'find' && args.includes('-delete')) return findRoots(args);
  return [];
}

function changedDirs(program: readonly string[], dirs: string[], home: string): string[] | null {
  const given = program.slice(1).find((arg) => arg === '-' || !arg.startsWith('-'));
  const target = given === undefined ? undefined : homeExpanded(given, home);
  if (target === '-' || (target !== undefined && UNKNOWN_WORD.test(target))) return null;
  const next =
    target === undefined ? [home] : dirs.map((dir) => resolveCommandPath(target, dir, home));
  const all = [...new Set([...dirs, ...next])];
  return all.length > MAX_DIRS ? null : all;
}

function moves(program: readonly string[]): boolean {
  const name = programName(program);
  return name === 'cd' || name === 'pushd';
}

interface Place {
  cwd: string;
  home: string;
}

interface ScopeMoves {
  at: number[];
  dirs: (string[] | null)[];
}

function movedScopes(tree: CommandTree, from: number): number[] {
  const moved = [from];
  if (tree.scopes[from]!.runner !== 'caller') return moved;
  for (let above = tree.scopes[from]!.parent; above >= 0; above = tree.scopes[above]!.parent) {
    moved.push(above);
    if (tree.scopes[above]!.runner === 'child') break;
  }
  return moved;
}

function dirsAt(moves: ScopeMoves, index: number): string[] | null {
  let low = 0;
  let high = moves.at.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (moves.at[middle]! < index) low = middle + 1;
    else high = middle;
  }
  return moves.dirs[low]!;
}

function scopeDirs(tree: CommandTree, place: Place): ScopeMoves[] {
  const movers: number[][] = tree.scopes.map(() => []);
  tree.commands.forEach((program, index) => {
    if (!moves(program)) return;
    for (const scope of movedScopes(tree, tree.scopeOf.get(program) ?? 0)) {
      movers[scope]!.push(index);
    }
  });
  const scoped: ScopeMoves[] = [];
  tree.scopes.forEach(({ parent, entered }, scope) => {
    const start = parent < 0 ? [place.cwd] : dirsAt(scoped[parent]!, entered);
    const dirs: (string[] | null)[] = [start];
    for (const index of movers[scope]!) {
      const before = dirs.at(-1)!;
      dirs.push(before === null ? null : changedDirs(tree.commands[index]!, before, place.home));
    }
    scoped.push({ at: movers[scope]!, dirs });
  });
  return scoped;
}

export function commandDirs(tree: CommandTree, cwd: string, home: string): string[] | null {
  const ends = scopeDirs(tree, { cwd, home }).map((scope) => scope.dirs.at(-1) ?? null);
  if (ends.includes(null)) return null;
  const all = [...new Set(ends.flatMap((dirs) => dirs ?? []))];
  return all.length > MAX_DIRS ? null : all;
}

function anchored(word: string): boolean {
  return word.startsWith('/') || word === '~' || word.startsWith('~/');
}

export function deleteTargets(tree: CommandTree, cwd: string, home: string): string[] | null {
  const targets: string[] = [];
  let scoped: ScopeMoves[] | null = null;
  for (const [index, program] of tree.commands.entries()) {
    if (moves(program)) continue;
    if (DELETERS.has(programName(program)) && tree.fedByXargs.includes(program)) return null;
    const words = deletedWords(program).map(withTempVariable);
    if (words.length === 0) continue;
    if (words.some((word) => UNKNOWN_WORD.test(word))) return null;
    scoped ??= scopeDirs(tree, { cwd, home });
    const dirs = dirsAt(scoped[tree.scopeOf.get(program) ?? 0]!, index);
    if (dirs === null && !words.every(anchored)) return null;
    for (const word of words) {
      for (const dir of dirs ?? [cwd]) targets.push(resolveCommandPath(word, dir, home));
    }
  }
  return targets;
}
