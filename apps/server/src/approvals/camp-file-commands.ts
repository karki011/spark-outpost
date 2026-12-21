import type { ModePosture } from '@spark-outpost/contracts';
import { protectedPath, refusalFor } from '../projects/path-policy.ts';
import { resolveCommandPath, splitCommandLine } from './commands.ts';
import type { ApprovalRequest, RequestRoot } from './decide.ts';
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

function plainOnDisk(
  roots: readonly RequestRoot[],
  command: FileCommand,
  resolved: readonly string[],
  files: FileLister,
): boolean {
  const hidden = files.hidden;
  if (!hidden) return false;
  const steps = new Set(resolved.flatMap((target) => withinCamp(roots, target)));
  if ([...steps].some((step) => hidden(step, false) !== false)) return false;
  return treeTargets(command, resolved).every((target) => hidden(target, true) === false);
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
  const touched = [...resolved];
  const copies = command.name === 'mv' || command.name === 'cp';
  const destination = copies ? resolved.at(-1)! : null;
  for (const source of copies ? resolved.slice(0, -1) : []) {
    touched.push(path.join(destination!, path.basename(source)));
  }
  for (const source of walkedTargets(command, resolved)) {
    const below = files.walk(source);
    if (below === null) return null;
    for (const file of below) {
      touched.push(file);
      if (destination === null) continue;
      const inside = path.relative(source, file);
      touched.push(path.join(destination, inside));
      touched.push(path.join(destination, path.basename(source), inside));
    }
  }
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

export function campFileCommand(
  command: string,
  cwd: string,
  home: string,
  roots: readonly RequestRoot[],
  files: FileLister,
): string[] | null {
  if (UNREADABLE_TEXT.test(command) || LONE_AMPERSAND.test(command)) return null;
  const parts = splitCommandLine(command);
  if (parts.length === 0) return null;
  const changed: string[] = [];
  for (const part of parts) {
    if (part.stdin !== null || part.fragment || part.redirected.length > 0) return null;
    const read = readCommand(part.tokens);
    if (!read || !read.paths.every(readableWord)) return null;
    const resolved = read.paths.map((word) => resolveCommandPath(word, cwd, home));
    if (holdsEarlierChange(walkedTargets(read, resolved), changed)) return null;
    const landed = landedPaths(read, resolved, files);
    if (landed === null || !landed.every((target) => changeable(roots, target))) return null;
    if (!plainOnDisk(roots, read, resolved, files)) return null;
    changed.push(...landed);
  }
  return [...new Set(changed)];
}

export function editsRunCampFiles(
  posture: ModePosture,
  request: ApprovalRequest,
  files: FileLister,
  allowsEdit: (edit: ApprovalRequest) => boolean,
): boolean {
  if (posture !== 'edits' || request.kind !== 'execute' || !request.command) return false;
  const cwd = commandCwd(request);
  const paths = campFileCommand(request.command, cwd, request.home, request.roots, files);
  if (paths === null) return false;
  return allowsEdit({
    ...request,
    kind: 'edit',
    toolKind: 'edit',
    command: null,
    paths,
    diffs: [],
  });
}
