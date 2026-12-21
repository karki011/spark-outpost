import type { ModePosture } from '@spark-outpost/contracts';
import { protectedPath, refusalFor } from '../projects/path-policy.ts';
import { resolveCommandPath, splitCommandLine } from './commands.ts';
import type { ApprovalRequest, Decision, RequestRoot } from './decide.ts';
import type { FileLister } from './file-lister.ts';
import { gatePaths as path } from './gate-path.ts';
import { commandCwd, place } from './request-place.ts';

interface ProgramFlags {
  letters: string;
  long: ReadonlySet<string>;
}

const PROGRAMS: ReadonlyMap<string, ProgramFlags> = new Map([
  ['mkdir', { letters: 'pv', long: new Set(['--parents', '--verbose']) }],
  ['touch', { letters: 'acm', long: new Set(['--no-create']) }],
  [
    'cp',
    {
      letters: 'afinpRrv',
      long: new Set([
        '--archive',
        '--force',
        '--interactive',
        '--no-clobber',
        '--recursive',
        '--verbose',
      ]),
    },
  ],
  [
    'mv',
    { letters: 'finv', long: new Set(['--force', '--interactive', '--no-clobber', '--verbose']) },
  ],
  [
    'chmod',
    {
      letters: 'Rfv',
      long: new Set(['--changes', '--quiet', '--recursive', '--silent', '--verbose']),
    },
  ],
]);

const MIN_PATHS: Readonly<Record<string, number>> = { cp: 2, mv: 2 };
const RECURSIVE_LETTERS = 'aRr';
const RECURSIVE_LONG = new Set(['--archive', '--recursive']);
const UNREADABLE_TEXT = /[$`<>|(){}[\]*?#!\\\n\r]/;
const LONE_AMPERSAND = /(?<!&)&(?!&)/;
const SYMBOLIC_CLAUSE = /^[ugoa]*(?:[-+=][rwxXt]*)+$/;
const OCTAL_MODE = /^[0-7]+$/;
const SET_ID_BITS = 0o6000;
const HIGHEST_MODE = 0o7777;

interface FileCommand {
  name: string;
  paths: string[];
  recursive: boolean;
  mode: string | null;
}

export const HIDDEN_FILES_REASON =
  'A file command that reaches a link, a nested repository or node_modules always asks';
export const PLAIN_AGENT_ASK = 'This command requires approval';

export function safeChmodMode(mode: string): boolean {
  if (OCTAL_MODE.test(mode)) {
    const bits = parseInt(mode, 8);
    return bits <= HIGHEST_MODE && (bits & SET_ID_BITS) === 0;
  }
  return mode.split(',').every((clause) => SYMBOLIC_CLAUSE.test(clause));
}

function readFlag(arg: string, flags: ProgramFlags, found: FileCommand): boolean {
  if (arg.startsWith('--')) {
    found.recursive ||= RECURSIVE_LONG.has(arg);
    return flags.long.has(arg);
  }
  const letters = arg.slice(1);
  found.recursive ||= [...letters].some((letter) => RECURSIVE_LETTERS.includes(letter));
  return letters !== '' && [...letters].every((letter) => flags.letters.includes(letter));
}

function readCommand(tokens: readonly string[]): FileCommand | null {
  const name = tokens[0] ?? '';
  const flags = PROGRAMS.get(name);
  if (!flags) return null;
  const found: FileCommand = { name, paths: [], recursive: false, mode: null };
  let ended = false;
  for (const arg of tokens.slice(1)) {
    const modeFirst = name === 'chmod' && found.mode === null;
    if (!ended && arg === '--') ended = true;
    else if (!ended && modeFirst && arg.startsWith('-') && safeChmodMode(arg)) found.mode = arg;
    else if (!ended && arg.startsWith('-') && arg !== '-') {
      if (!readFlag(arg, flags, found)) return null;
    } else if (modeFirst) found.mode = arg;
    else found.paths.push(arg);
  }
  if (name === 'chmod' && (found.mode === null || !safeChmodMode(found.mode))) return null;
  return found.paths.length >= (MIN_PATHS[name] ?? 1) ? found : null;
}

function readableWord(word: string): boolean {
  if (word === '' || word === '-') return false;
  return !word.startsWith('~') || word === '~' || word.startsWith('~/');
}

function changeable(roots: readonly RequestRoot[], target: string): boolean {
  const { relative, root } = place(roots, target);
  if (relative === null || !root) return false;
  if (relative.split('/').some((segment) => segment.toLowerCase() === '.git')) return false;
  return protectedPath(relative) === null && refusalFor(relative, 'write', root.ignore) === null;
}

function withinCamp(roots: readonly RequestRoot[], target: string): string[] {
  const { relative, root } = place(roots, target);
  if (relative === null || !root) return [target];
  const segments = relative.split('/');
  return segments.map((_segment, index) => path.join(root.path, ...segments.slice(0, index + 1)));
}

function treeTargets(command: FileCommand, resolved: readonly string[]): string[] {
  const walked = walkedTargets(command, resolved);
  const movesTrees = command.name === 'mv' || (command.name === 'cp' && command.recursive);
  return movesTrees ? [...walked, resolved.at(-1)!] : walked;
}

function arrivals(command: FileCommand, resolved: readonly string[]): string[] {
  if (command.name !== 'mv' && command.name !== 'cp') return [];
  const destination = resolved.at(-1)!;
  return resolved.slice(0, -1).map((source) => path.join(destination, path.basename(source)));
}

function plainOnDisk(
  roots: readonly RequestRoot[],
  command: FileCommand,
  resolved: readonly string[],
  files: FileLister,
): boolean | null {
  const hidden = files.hidden;
  if (!hidden) return null;
  const named = [...resolved, ...arrivals(command, resolved)];
  const steps = new Set(named.flatMap((target) => withinCamp(roots, target)));
  const shallow = [...steps].map((step) => hidden(step, false));
  const deep = treeTargets(command, resolved).map((target) => hidden(target, true));
  const answers = [...shallow, ...deep];
  if (answers.includes(true)) return false;
  return answers.every((answer) => answer === false) ? true : null;
}

function walkedTargets(command: FileCommand, resolved: readonly string[]): string[] {
  if (command.name === 'mv' || (command.name === 'cp' && command.recursive)) {
    return resolved.slice(0, -1);
  }
  return command.name === 'chmod' && command.recursive ? [...resolved] : [];
}

function landedPaths(
  command: FileCommand,
  resolved: readonly string[],
  files: FileLister,
): string[] | null {
  const tree = files.tree;
  if (!tree) return null;
  const sources = walkedTargets(command, resolved);
  const trees = sources.map((source) => tree(source));
  if (trees.some((below) => below === null)) return null;
  const destination = command.name === 'mv' || command.name === 'cp' ? resolved.at(-1)! : null;
  const touched = [...resolved, ...arrivals(command, resolved)];
  sources.forEach((source, index) => {
    for (const entry of trees[index]!) {
      touched.push(entry);
      if (destination === null) continue;
      const inside = path.relative(source, entry);
      touched.push(path.join(destination, inside));
      touched.push(path.join(destination, path.basename(source), inside));
    }
  });
  return touched;
}

function holdsEarlierChange(sources: readonly string[], earlier: readonly string[]): boolean {
  return sources.some((source) =>
    earlier.some((changed) => {
      const inside = path.relative(source, changed);
      return inside === '' || (!inside.startsWith('..') && !path.isAbsolute(inside));
    }),
  );
}

function readParts(command: string): FileCommand[] | null {
  if (UNREADABLE_TEXT.test(command) || LONE_AMPERSAND.test(command)) return null;
  const parts = splitCommandLine(command);
  if (parts.length === 0) return null;
  const reads: FileCommand[] = [];
  for (const part of parts) {
    if (part.stdin !== null || part.fragment || part.redirected.length > 0) return null;
    const read = readCommand(part.tokens);
    if (!read || !read.paths.every(readableWord)) return null;
    reads.push(read);
  }
  return reads;
}

interface CampFiles {
  paths: string[];
  hidden: boolean;
}

export function campFileCommand(
  command: string,
  cwd: string,
  home: string,
  roots: readonly RequestRoot[],
  files: FileLister,
): CampFiles | null {
  const reads = readParts(command);
  if (reads === null) return null;
  const changed: string[] = [];
  let known = true;
  let hides = false;
  for (const read of reads) {
    const resolved = read.paths.map((word) => resolveCommandPath(word, cwd, home));
    if (holdsEarlierChange(walkedTargets(read, resolved), changed)) return null;
    const landed = landedPaths(read, resolved, files);
    const plain = plainOnDisk(roots, read, resolved, files);
    const named = [...resolved, ...arrivals(read, resolved)];
    if (!named.every((target) => changeable(roots, target))) return null;
    const placed = landed ?? named;
    hides ||= plain === false;
    known &&= landed !== null && plain === true;
    known &&= placed.every((target) => changeable(roots, target));
    changed.push(...placed);
  }
  const paths = [...new Set(changed)];
  if (hides) return { paths, hidden: true };
  return known ? { paths, hidden: false } : null;
}

export function campFilesAsEdit(
  posture: ModePosture,
  request: ApprovalRequest,
  files: FileLister,
  decideEdit: (edit: ApprovalRequest) => Decision,
): Decision | null {
  if (posture !== 'edits' || request.kind !== 'execute' || !request.command) return null;
  const cwd = commandCwd(request);
  const found = campFileCommand(request.command, cwd, request.home, request.roots, files);
  if (found === null) return null;
  const decided = decideEdit({
    ...request,
    kind: 'edit',
    toolKind: 'edit',
    command: null,
    paths: found.paths,
    diffs: [],
  });
  if (decided.verdict === 'reject') return decided;
  if (found.hidden) return { verdict: 'ask', reason: HIDDEN_FILES_REASON };
  return decided.verdict === 'ask' ? null : decided;
}
