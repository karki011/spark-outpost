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
  shellScripts: Map<string[], number>;
  chainStarts: { scope: number; at: number }[];
  heldMoves: Set<string[]>;
}

type Runner = 'child' | 'substitution' | 'caller';

interface Scope {
  parent: number;
  entered: number;
  runner: Runner;
  anywhere: boolean;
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

function addShell(tree: CommandTree, program: string[], depth: number, scope: number): void {
  const flag = program.findIndex((token, index) => index > 0 && SHELL_SCRIPT_FLAG.test(token));
  if (flag > 0) {
    const script = program[flag + 1];
    if (script === undefined) tree.opaque = true;
    else {
      const inner = ownScope(tree, scope, 'child');
      tree.shellScripts.set(program, inner);
      addScript(tree, script, depth + 1, inner);
    }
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
  return tree.scopes.push({ parent, entered, runner, anywhere: false }) - 1;
}

function fedScope(tree: CommandTree, parent: number, runner: Runner, anywhere: boolean): number {
  const entered = anywhere ? Infinity : tree.commands.length;
  return tree.scopes.push({ parent, entered, runner, anywhere }) - 1;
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
  const enterFed = (after: number, receiver: string[] | null) => {
    const inner = receiver ? tree.shellScripts.get(receiver) : undefined;
    for (const text of fed.get(after) ?? []) {
      const own = !placed
        ? fedScope(tree, scope, 'caller', true)
        : inner === undefined
          ? fedScope(tree, scope, fedRunner(lines[after - 1]?.tokens), false)
          : fedScope(tree, inner, 'caller', true);
      addScript(tree, text, depth + 1, own);
    }
  };
  enterFed(0, null);
  let previous: string[] | null = null;
  lines.forEach(({ tokens, stdin, fragment, redirected, chained }, index) => {
    if (!chained) tree.chainStarts.push({ scope, at: tree.commands.length });
    const program = addCommand(tree, tokens, depth, scope, redirected);
    const alone = program?.length === tokens.length && stdin === null && !fragment;
    if (program && alone && moves(program) && lines[index + 1]?.chained) {
      tree.heldMoves.add(program);
    }
    if (program && stdin) tree.stdinFrom.set(program, stdin === 'pipe' ? previous : null);
    if (program && fragment) tree.fragments.push(program);
    previous = program;
    enterFed(index + 1, program);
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
    scopes: [{ parent: -1, entered: 0, runner: 'child', anywhere: false }],
    shellScripts: new Map(),
    chainStarts: [],
    heldMoves: new Set(),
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

function anchored(word: string): boolean {
  return word.startsWith('/') || word === '~' || word.startsWith('~/');
}

export interface Dirs {
  known: readonly string[];
  unknown: boolean;
}

function enteredDirs(program: readonly string[], dirs: Dirs, home: string): Dirs {
  const given = program.slice(1).find((arg) => arg === '-' || !arg.startsWith('-'));
  const target = given === undefined ? '~' : homeExpanded(given, home);
  if (target === '-' || UNKNOWN_WORD.test(target)) return { known: dirs.known, unknown: true };
  const next = dirs.known.map((dir) => resolveCommandPath(target, dir, home));
  return { known: [...new Set(next)], unknown: dirs.unknown };
}

function eitherDirs(first: Dirs, second: Dirs): Dirs {
  const known = [...new Set([...first.known, ...second.known])];
  const unknown = first.unknown || second.unknown;
  return known.length > MAX_DIRS ? { known: first.known, unknown: true } : { known, unknown };
}

function changedDirs(program: readonly string[], dirs: Dirs, home: string): Dirs {
  return eitherDirs(dirs, enteredDirs(program, dirs, home));
}

export function withRawMoves(dirs: Dirs, entered: readonly string[], place: Place): Dirs {
  let raw: Dirs = { known: [place.cwd], unknown: false };
  for (const target of entered) raw = changedDirs(['cd', target], raw, place.home);
  return eitherDirs(dirs, raw);
}

function moves(program: readonly string[]): boolean {
  const name = programName(program);
  return name === 'cd' || name === 'pushd';
}

interface Place {
  cwd: string;
  home: string;
}

interface Mover {
  index: number;
  floatedFrom: number;
  own: boolean;
}

interface ScopeMoves {
  at: number[];
  dirs: Dirs[];
  all: Dirs;
}

function addMover(tree: CommandTree, movers: Mover[][], index: number, from: number): void {
  let floatedFrom = -1;
  for (let scope = from; scope >= 0; scope = tree.scopes[scope]!.parent) {
    movers[scope]!.push({ index, floatedFrom, own: scope === from });
    const { runner, anywhere } = tree.scopes[scope]!;
    if (scope === from ? runner !== 'caller' : runner === 'child') return;
    if (floatedFrom < 0 && anywhere) floatedFrom = scope;
  }
}

function dirsAt(moves: ScopeMoves, index: number): Dirs {
  let low = 0;
  let high = moves.at.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (moves.at[middle]! < index) low = middle + 1;
    else high = middle;
  }
  return moves.dirs[low]!;
}

interface ScopeRun {
  start: Dirs;
  movers: readonly Mover[];
  chainStarts: readonly number[];
}

function anyOrder(tree: CommandTree, run: ScopeRun, home: string): ScopeMoves {
  const floated = run.movers.filter((mover) => mover.floatedFrom >= 0);
  const own = run.movers.filter((mover) => mover.floatedFrom < 0);
  let reached = run.start;
  for (const { index } of [...own, ...floated, ...own]) {
    reached = changedDirs(tree.commands[index]!, reached, home);
  }
  const unordered = new Set(floated.map((mover) => mover.floatedFrom)).size > 1;
  const all = { known: reached.known, unknown: reached.unknown || unordered };
  return { at: [], dirs: [all], all };
}

function inOrder(tree: CommandTree, run: ScopeRun, home: string): ScopeMoves {
  const steps = [
    ...run.movers.map((mover) => ({ at: mover.index, mover })),
    ...run.chainStarts.map((at) => ({ at: at - 0.5, mover: null })),
  ].sort((first, second) => first.at - second.at);
  let all = run.start;
  let now = run.start;
  const dirs = [now];
  for (const { mover } of steps) {
    if (mover === null) now = all;
    else {
      const program = tree.commands[mover.index]!;
      const entered = enteredDirs(program, now, home);
      now = mover.own && tree.heldMoves.has(program) ? entered : eitherDirs(now, entered);
      all = eitherDirs(all, now);
    }
    dirs.push(now);
  }
  return { at: steps.map((step) => step.at), dirs, all };
}

function scopeDirs(tree: CommandTree, place: Place): ScopeMoves[] {
  const movers: Mover[][] = tree.scopes.map(() => []);
  const chainStarts: number[][] = tree.scopes.map(() => []);
  for (const { scope, at } of tree.chainStarts) chainStarts[scope]!.push(at);
  tree.commands.forEach((program, index) => {
    if (moves(program)) addMover(tree, movers, index, tree.scopeOf.get(program) ?? 0);
  });
  const scoped: ScopeMoves[] = [];
  tree.scopes.forEach(({ parent, entered }, scope) => {
    const start =
      parent < 0 ? { known: [place.cwd], unknown: false } : dirsAt(scoped[parent]!, entered);
    const run = { start, movers: movers[scope]!, chainStarts: chainStarts[scope]! };
    const floats = run.movers.some((mover) => mover.floatedFrom >= 0);
    scoped.push(floats ? anyOrder(tree, run, place.home) : inOrder(tree, run, place.home));
  });
  return scoped;
}

function allDirs(scoped: readonly ScopeMoves[]): Dirs {
  const ends = scoped.map((scope) => scope.all);
  const known = [...new Set(ends.flatMap((dirs) => dirs.known))];
  const unknown = ends.some((dirs) => dirs.unknown) || known.length > MAX_DIRS;
  return { known: known.slice(0, MAX_DIRS), unknown };
}

export function commandDirs(tree: CommandTree, cwd: string, home: string): string[] | null {
  const all = allDirs(scopeDirs(tree, { cwd, home }));
  return all.unknown ? null : [...all.known];
}

export interface TreeDirs {
  all: Dirs;
  of: (program: string[]) => Dirs;
}

export function treeDirs(tree: CommandTree, cwd: string, home: string): TreeDirs {
  const scoped = scopeDirs(tree, { cwd, home });
  const indexes = new Map(tree.commands.map((program, index) => [program, index]));
  return {
    all: allDirs(scoped),
    of: (program) => dirsAt(scoped[tree.scopeOf.get(program) ?? 0]!, indexes.get(program) ?? 0),
  };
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
    if (dirs.unknown && !words.every(anchored)) return null;
    for (const word of words) {
      for (const dir of dirs.known) targets.push(resolveCommandPath(word, dir, home));
    }
  }
  return targets;
}
