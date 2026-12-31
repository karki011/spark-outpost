import {
  DELETERS,
  MOVERS,
  UNKNOWN_WORD,
  argumentWords,
  findRoots,
  type CommandTree,
} from './command-tree.ts';
import { operandWords, programName, resolveCommandPath } from './commands.ts';
import { withTempVariable } from './temp-dirs.ts';
import { homeExpanded } from './word-shapes.ts';

const MAX_DIRS = 16;
const OWN_PLACE = /^(?:\/|~(?:\/|$)|\.{1,2}(?:\/|$))/;

function deletedWords(program: readonly string[]): string[] {
  const name = programName(program);
  const args = program.slice(1);
  if (DELETERS.has(name)) return operandWords(args);
  if (name === 'find' && args.includes('-delete')) return findRoots(args);
  return [];
}

function anchored(word: string): boolean {
  return word.startsWith('/') || word === '~' || word.startsWith('~/');
}

export interface Dirs {
  known: readonly string[];
  unknown: boolean;
  overflowed: boolean;
}

const STACK_ENTRY = /^[-+]\d*$/;

export function dirsAt(cwd: string): Dirs {
  return { known: [cwd], unknown: false, overflowed: false };
}

interface Shell {
  home: string;
  searchPath: boolean;
}

function enteredDirs(operands: readonly string[], dirs: Dirs, shell: Shell): Dirs {
  const given = operands.find((arg) => STACK_ENTRY.test(arg) || !arg.startsWith('-'));
  const target = given === undefined ? '~' : homeExpanded(given, shell.home);
  if (STACK_ENTRY.test(target) || UNKNOWN_WORD.test(target)) return { ...dirs, unknown: true };
  const next = dirs.known.map((dir) => resolveCommandPath(target, dir, shell.home));
  const searched = shell.searchPath && !OWN_PLACE.test(target);
  return { ...dirs, known: [...new Set(next)], unknown: dirs.unknown || searched };
}

function moveOperands(tree: CommandTree, index: number): string[] {
  return argumentWords(tree, tree.commands[index]!).slice(1);
}

function narrows(tree: CommandTree, program: string[]): boolean {
  return !tree.opaque && !reruns(tree) && tree.heldMoves.has(program);
}

function eitherDirs(first: Dirs, second: Dirs): Dirs {
  const known = [...new Set([...first.known, ...second.known])];
  const unknown = first.unknown || second.unknown;
  const overflowed = first.overflowed || second.overflowed;
  if (known.length > MAX_DIRS) return { known: first.known, unknown: true, overflowed: true };
  return { known, unknown, overflowed };
}

export function withRawMoves(
  tree: CommandTree,
  dirs: Dirs,
  entered: readonly string[],
  place: Place,
): Dirs {
  const shell = { home: place.home, searchPath: tree.searchPath };
  let raw = dirsAt(place.cwd);
  for (const target of entered) raw = eitherDirs(raw, enteredDirs([target], raw, shell));
  return eitherDirs(dirs, raw);
}

function moves(program: readonly string[]): boolean {
  return MOVERS.has(programName(program));
}

function reruns(tree: CommandTree): boolean {
  return tree.definesCode || tree.loopedMoves.size > 0;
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

function dirsWhen(moves: ScopeMoves, index: number): Dirs {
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

function anyOrder(tree: CommandTree, run: ScopeRun, shell: Shell): ScopeMoves {
  const floated = run.movers.filter((mover) => mover.floatedFrom >= 0);
  const own = run.movers.filter((mover) => mover.floatedFrom < 0);
  let reached = run.start;
  for (const { index } of [...own, ...floated, ...own]) {
    reached = eitherDirs(reached, enteredDirs(moveOperands(tree, index), reached, shell));
  }
  const unordered = new Set(floated.map((mover) => mover.floatedFrom)).size > 1;
  const all = { ...reached, unknown: reached.unknown || unordered };
  return { at: [], dirs: [all], all };
}

function inOrder(tree: CommandTree, run: ScopeRun, shell: Shell): ScopeMoves {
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
      const entered = enteredDirs(moveOperands(tree, mover.index), now, shell);
      const narrowed = mover.own && narrows(tree, tree.commands[mover.index]!);
      now = narrowed ? entered : eitherDirs(now, entered);
      all = eitherDirs(all, now);
    }
    dirs.push(now);
  }
  return { at: steps.map((step) => step.at), dirs, all };
}

function rerun(tree: CommandTree, ran: ScopeMoves, movers: readonly Mover[]): ScopeMoves {
  const compounds = movers.some(({ index }) => {
    if (!tree.definesCode && !tree.loopedMoves.has(tree.commands[index]!)) return false;
    const target = moveOperands(tree, index).find((arg) => !arg.startsWith('-'));
    return target !== undefined && !anchored(target);
  });
  const all = { ...ran.all, unknown: ran.all.unknown || compounds };
  return { at: [], dirs: [all], all };
}

function startDirs(parent: ScopeMoves | undefined, entered: number, cwd: string): Dirs {
  if (!parent) return dirsAt(cwd);
  return entered === Infinity ? parent.all : dirsWhen(parent, entered);
}

function scopeDirs(tree: CommandTree, place: Place): ScopeMoves[] {
  const shell = { home: place.home, searchPath: tree.searchPath };
  const movers: Mover[][] = tree.scopes.map(() => []);
  const chainStarts: number[][] = tree.scopes.map(() => []);
  for (const { scope, at } of tree.chainStarts) chainStarts[scope]!.push(at);
  tree.commands.forEach((program, index) => {
    if (moves(program)) addMover(tree, movers, index, tree.scopeOf.get(program) ?? 0);
  });
  const scoped: ScopeMoves[] = [];
  tree.scopes.forEach(({ parent, entered }, scope) => {
    const start = startDirs(scoped[parent], entered, place.cwd);
    const run = { start, movers: movers[scope]!, chainStarts: chainStarts[scope]! };
    const floats = run.movers.some((mover) => mover.floatedFrom >= 0);
    const ran = floats ? anyOrder(tree, run, shell) : inOrder(tree, run, shell);
    scoped.push(reruns(tree) ? rerun(tree, ran, run.movers) : ran);
  });
  return scoped;
}

function allDirs(scoped: readonly ScopeMoves[]): Dirs {
  const ends = scoped.map((scope) => scope.all);
  const known = [...new Set(ends.flatMap((dirs) => dirs.known))];
  const overflowed = ends.some((dirs) => dirs.overflowed) || known.length > MAX_DIRS;
  const unknown = ends.some((dirs) => dirs.unknown) || overflowed;
  return { known: known.slice(0, MAX_DIRS), unknown, overflowed };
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
    of: (program) => dirsWhen(scoped[tree.scopeOf.get(program) ?? 0]!, indexes.get(program) ?? 0),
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
    const dirs = dirsWhen(scoped[tree.scopeOf.get(program) ?? 0]!, index);
    if (dirs.unknown && !words.every(anchored)) return null;
    for (const word of words) {
      for (const dir of dirs.known) targets.push(resolveCommandPath(word, dir, home));
    }
  }
  return targets;
}
