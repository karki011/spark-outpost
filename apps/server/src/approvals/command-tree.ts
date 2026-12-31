import { programName, splitCommandLine, unwrapCommand, type SimpleCommand } from './commands.ts';
import { hereScriptsApart } from './here-text.ts';
import { HEREDOC } from './inline-code.ts';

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
  trustsMoves: boolean;
  definesCode: boolean;
  openLoops: number;
  loopedMoves: Set<string[]>;
  searchPath: boolean;
}

type Runner = 'child' | 'substitution' | 'caller';

export interface Scope {
  parent: number;
  entered: number;
  runner: Runner;
  anywhere: boolean;
}

const MAX_NESTING = 8;
const MAX_PLACED_SCRIPTS = 32;
export const SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
export const MOVERS = new Set(['cd', 'pushd', 'chdir']);
export const DELETERS = new Set(['rm', 'rmdir', 'unlink', 'shred', 'srm', 'trash']);
const FIND_EXECS = new Set(['-exec', '-execdir', '-ok', '-okdir']);
const FIND_EXEC_ENDS = new Set([';', '+']);
const FIND_LEADING_OPTION = /^-(?:[HLP]|O\d*)$/;
const SHELL_SCRIPT_FLAG = /^-[a-z]*c[a-z]*$/;
const STDIN_SCRIPT_FLAG = /^-[a-z]*s[a-z]*$/;
export const UNKNOWN_WORD = /\$|`/;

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
  if (MOVERS.has(name) && tree.openLoops > 0) tree.loopedMoves.add(program);
  if (SHELLS.has(name)) addShell(tree, program, depth, scope);
  else if (name === 'eval') addScript(tree, program.slice(1).join(' '), depth + 1, scope);
  else if (name === 'trap') {
    tree.definesCode = true;
    const handler = program.slice(1).find((arg) => !arg.startsWith('-'));
    if (handler !== undefined) addScript(tree, handler, depth + 1, scope);
  } else if (name === 'find') {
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

const PLAIN_DIR = /^[A-Za-z0-9_./+@%,:=][A-Za-z0-9_./+@%,:=-]*$/;
const SEARCH_PATH = /cdpath/i;
const CHANGES_CD =
  /\balias\b|\benable\b|\bunset\b|\bpopd\b|\bcdable_?vars\b|\bauto_?cd\b|\bsetopt\b|\bchpwd\b/i;
const DEFINES_FUNCTION = /\(\s*\)|\bfunction\b/;
const QUOTED = /'[^']*'|"(?:[^"\\]|\\.)*"/g;
const LOOP_STARTS = new Set(['for', 'while', 'until', 'select', 'repeat']);

function bare(command: string): string {
  return command.replace(/["'\\]/g, '');
}

function holdsMove(line: SimpleCommand, next: SimpleCommand | undefined): boolean {
  const { tokens, stdin, fragment, redirected, afterOr } = line;
  if (tokens[0] !== 'cd' || tokens.length > 2 || redirected.length > 0) return false;
  if (stdin !== null || fragment || afterOr || !next?.chained) return false;
  return tokens.length === 1 || PLAIN_DIR.test(tokens[1]!);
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
  if (DEFINES_FUNCTION.test(here.rest.replace(QUOTED, ''))) tree.definesCode = true;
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
    if (tokens.some((token) => LOOP_STARTS.has(token))) tree.openLoops += 1;
    if (tokens[0] === 'done') tree.openLoops = Math.max(0, tree.openLoops - 1);
    const program = addCommand(tree, tokens, depth, scope, redirected);
    if (program && tree.trustsMoves && holdsMove(lines[index]!, lines[index + 1])) {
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
    trustsMoves: !CHANGES_CD.test(bare(command)),
    definesCode: false,
    openLoops: 0,
    loopedMoves: new Set(),
    searchPath: SEARCH_PATH.test(command),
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
