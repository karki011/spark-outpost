import { UNPLACED_WRITE_REASON } from '@spark-outpost/contracts';
import { gatePaths as path } from './gate-path.ts';
import { isSecretPath } from '../projects/path-policy.ts';
import { deleteTargets, dirsAt, treeDirs, withRawMoves } from './command-dirs.ts';
import { commandTree, treeWords, type CommandTree } from './command-tree.ts';
import { resolveCommandPath } from './commands.ts';
import type { ApprovalRequest, Decision } from './decide.ts';
import type { FileLister } from './file-lister.ts';
import { readConcern } from './file-reads.ts';
import {
  knownWorktreeAdds,
  unplacedWorktreeAdds,
  worktreeAdds,
  worktreeRemoves,
} from './git-worktrees.ts';
import {
  commandCwd,
  homeRelative,
  isSecretTarget,
  isRoot,
  outsideRoots,
  placedLabel,
  secretPlaces,
  secretReadAsks,
} from './request-place.ts';
import { rawFindings } from './raw-write-scan.ts';
import { changesNothing, partRequests, type ShellView } from './shell-view.ts';
import { inTempDir } from './temp-dirs.ts';
import { unreadWriteTargets } from './unread-writes.ts';
import {
  movedAway,
  placedMoves,
  placedPaths,
  placedWords,
  placedWriteTargets,
  sitedIn,
  workingDirWord,
  writeTargets,
  type PlacedWords,
} from './write-targets.ts';

export const OUTSIDE_DELETE_REASON = 'Deleting outside the repo always asks';
export const OUTSIDE_WRITE_REASON = UNPLACED_WRITE_REASON;
export const SECRET_REASON =
  'Changing a secret file always asks, and so does reading one listed in .sparkignore';

export interface RailAsk {
  rail: 'outside_delete' | 'outside_write' | 'secret';
  reason: string;
  paths: string[];
}

export type RailRuleId = 'WriteOutside' | 'SecretFile(edit)' | 'SecretFile(read)';
export type RailsWanted = (rule: RailRuleId) => boolean;

export const EVERY_RAIL: RailsWanted = () => true;

export type OutsideWriteAsks = 'all' | 'targeted' | 'none';

export function railRule(rail: RailAsk['rail'], reading: boolean): RailRuleId {
  if (rail !== 'secret') return 'WriteOutside';
  return reading ? 'SecretFile(read)' : 'SecretFile(edit)';
}

const SHOWN_PATHS = 2;

function shortList(names: readonly string[]): string {
  const first = names.slice(0, SHOWN_PATHS);
  const more = names.length - first.length;
  return more > 0 ? `${first.join(', ')} and ${more} more` : first.join(', ');
}

function listed(paths: readonly string[], home: string): string {
  return shortList(paths.map((target) => homeRelative(target, home)));
}

export function outsideDeleteReason(paths: readonly string[], home: string): string {
  return `This deletes ${listed(paths, home)}, which is outside the camp folders`;
}

export function outsideWriteReason(paths: readonly string[], home: string): string {
  return `This changes ${listed(paths, home)}, which is outside the camp folders`;
}

function leavesProject(request: ApprovalRequest, target: string): boolean {
  return outsideRoots(request, target) && !inTempDir(target);
}

function unique(paths: readonly string[]): string[] {
  return [...new Set(paths)];
}

interface Net {
  written: PlacedWords;
  deleted: PlacedWords;
  moved: string[];
  words: string[];
  overflowed: boolean;
}

const NOTHING: PlacedWords = {
  known: [],
  byLiteralPart: [],
  unplaced: false,
  unknown: false,
  overflowed: false,
};
const NO_NET: Net = { written: NOTHING, deleted: NOTHING, moved: [], words: [], overflowed: false };

function netFound(request: ApprovalRequest, tree: CommandTree | null): Net {
  if (!tree || !request.command) return NO_NET;
  const cwd = commandCwd(request);
  const unread =
    tree.opaque ||
    placedWriteTargets(request.command, cwd, request.home).unread ||
    worktreeAdds(request.command, cwd, request.home) === null;
  if (!unread) return NO_NET;
  const found = rawFindings(request.command);
  const place = { cwd, home: request.home };
  const dirs = withRawMoves(tree, treeDirs(tree, cwd, request.home).all, found.entered, place);
  const placed = (words: readonly string[]) =>
    placedWords(sitedIn(words.map(workingDirWord), dirs), request.home);
  return {
    written: placed(found.written),
    deleted: placed(found.deleted),
    moved: placedMoves(sitedIn(found.moved, dirs), request.home),
    words: [...found.written, ...found.deleted, ...found.moved],
    overflowed: dirs.overflowed,
  };
}

function outsideDeletes(
  request: ApprovalRequest,
  tree: CommandTree | null,
  net: Net,
): string[] | null {
  const named = request.toolKind === 'delete' ? request.paths : [];
  if (!tree || !request.command) return named.filter((target) => leavesProject(request, target));
  const cwd = commandCwd(request);
  const deleted = deleteTargets(tree, cwd, request.home);
  const removed = worktreeRemoves(request.command, cwd, request.home);
  if (deleted === null || removed === null) return null;
  if (net.deleted.unplaced || net.deleted.unknown) return null;
  return unique([...named, ...deleted, ...removed, ...net.deleted.known]).filter((target) =>
    leavesProject(request, target),
  );
}

function outsideOf(request: ApprovalRequest) {
  return (target: string) => leavesProject(request, target) && !isRoot(request, target);
}

interface OutsideWrites {
  known: string[];
  unknown: 'targeted' | 'untargeted' | null;
}

function outsideWrites(request: ApprovalRequest, found: Net): OutsideWrites {
  if (!request.command) return { known: [], unknown: null };
  const { command, home } = request;
  const cwd = commandCwd(request);
  const leaves = outsideOf(request);
  const added = worktreeAdds(command, cwd, home);
  const placed = placedWriteTargets(command, cwd, home);
  const net = found.written;
  const movedRoots = unique([...movedAway(command, cwd, home), ...found.moved]).filter((target) =>
    isRoot(request, target),
  );
  const knownAdds = knownWorktreeAdds(command, cwd, home);
  const named = unique([...placed.known, ...knownAdds, ...net.known]).filter(leaves);
  const known = [...named, ...movedRoots];
  const here = dirsAt(cwd);
  const addedByLiteralPart = placedPaths(unplacedWorktreeAdds(command), here, home);
  const byLiteralPart = [...placed.byLiteralPart, ...addedByLiteralPart, ...net.byLiteralPart];
  const lost = placed.overflowed || net.overflowed || (found.overflowed && found.moved.length > 0);
  if (lost || byLiteralPart.some(leaves)) return { known, unknown: 'targeted' };
  const unread = placed.unread && unreadWriteTargets(command, cwd, home).some(leaves);
  const unplaced = placed.unplaced || net.unplaced;
  return { known, unknown: added === null || unread || unplaced ? 'untargeted' : null };
}

const READ_TOOL_KINDS = new Set(['read', 'search']);

export function readsWithoutChanging(request: ApprovalRequest, view: ShellView | null): boolean {
  if (request.command) return changesNothing(request, view);
  return request.kind === 'other' && READ_TOOL_KINDS.has(request.toolKind ?? '');
}

type SecretTest = (target: string) => boolean;

function secretAsks(request: ApprovalRequest, reading: boolean): SecretTest {
  return reading
    ? (target) => secretReadAsks(request.roots, target)
    : (target) => isSecretTarget(request.roots, target);
}

function secretTargets(
  request: ApprovalRequest,
  tree: CommandTree | null,
  reading: boolean,
  net: Net,
): string[] {
  const asks = secretAsks(request, reading);
  const named = request.paths.filter(asks);
  if (!tree) return named;
  const cwd = commandCwd(request);
  const dirs = treeDirs(tree, cwd, request.home);
  const secretAt = (word: string, dir: string): string[] => {
    const target = resolveCommandPath(word, dir, request.home);
    const secret = (!reading && isSecretPath(path.basename(word))) || asks(target);
    if (!secret) return [];
    if (!CODE_WORD.test(word)) return [target];
    const quoted = quotedSecrets(word, (literal) => {
      const inner = resolveCommandPath(literal, dir, request.home);
      return (!reading && isSecretPath(path.basename(literal))) || asks(inner) ? inner : null;
    });
    return quoted.length > 0 ? quoted : [target];
  };
  const words = tree.commands.flatMap((program) => {
    const places = unique([cwd, ...dirs.of(program).known]);
    return program
      .filter((word) => word !== '' && !word.startsWith('-') && !word.startsWith('!'))
      .flatMap((word) => places.flatMap((dir) => secretAt(word, dir)));
  });
  const lost = net.overflowed || dirs.all.overflowed;
  const anywhere = lost ? secretsAnywhere(request, [...treeWords(tree), ...net.words], asks) : [];
  return unique([...named, ...words, ...netSecrets(request, net, reading), ...anywhere]);
}

function secretsAnywhere(request: ApprovalRequest, words: string[], asks: SecretTest): string[] {
  return unique(words)
    .filter((word) => PLAIN_RELATIVE.test(word))
    .flatMap((word) => secretPlaces(request.roots, word, asks));
}

function netSecrets(request: ApprovalRequest, net: Net, reading: boolean): string[] {
  if (reading) return [];
  const cwd = commandCwd(request);
  const named = net.words
    .filter((word) => !word.startsWith('-') && isSecretPath(path.basename(word)))
    .map((word) => resolveCommandPath(word, cwd, request.home));
  const placed = [net.written, net.deleted].flatMap((found) => [
    ...found.known,
    ...found.byLiteralPart,
  ]);
  const listed = (target: string) =>
    !isSecretPath(path.basename(target)) && isSecretTarget(request.roots, target);
  return unique([...named, ...[...placed, ...net.moved].filter(listed)]);
}

const PLAIN_RELATIVE = /^[^-!/~$`'"()\s][^$`'"()\s]*$/;
const CODE_WORD = /['"()\s]/;
const QUOTED_LITERAL = /(['"])([^'"\n]+)\1/g;

function quotedSecrets(word: string, secretTarget: (literal: string) => string | null): string[] {
  return [...word.matchAll(QUOTED_LITERAL)].flatMap(([, , literal]) => {
    const target = secretTarget(literal!);
    return target ? [target] : [];
  });
}

interface SecretsFound {
  targets: string[];
  inCode: boolean;
}

function secretsReached(
  request: ApprovalRequest,
  tree: CommandTree | null,
  files: FileLister,
  reading: boolean,
): SecretsFound | null {
  if (!request.command || !tree) return null;
  const reached: string[] = [];
  const inCode: string[] = [];
  const asks = secretAsks(request, reading);
  const concern = readConcern(request.command, tree, {
    cwd: commandCwd(request),
    home: request.home,
    isSecret: (target) => {
      const secret = asks(target);
      if (secret) reached.push(target);
      return secret;
    },
    readAsks: (target) => secretReadAsks(request.roots, target),
    files,
    inCode: (targets) => inCode.push(...targets),
  });
  if (concern !== 'secret') return null;
  return inCode.length > 0
    ? { targets: unique(inCode), inCode: true }
    : { targets: unique(reached), inCode: false };
}

const SECRET_ASK: RailAsk = { rail: 'secret', reason: SECRET_REASON, paths: [] };
const TOOL_CHANGES = new Set(['delete', 'move']);

function changedTargets(request: ApprovalRequest, tree: CommandTree | null): string[] {
  if (!request.command || !tree) {
    return request.kind === 'edit' || TOOL_CHANGES.has(request.toolKind ?? '') ? request.paths : [];
  }
  const cwd = commandCwd(request);
  return [
    ...(writeTargets(request.command, cwd, request.home) ?? []),
    ...(deleteTargets(tree, cwd, request.home) ?? []),
  ];
}

type SecretUse = 'changes' | 'reads' | 'uses' | 'runs';

function secretReason(names: string, count: number, use: SecretUse, ignored: boolean): string {
  const kind = count > 1 ? 'secret files' : 'a secret file';
  if (use === 'changes') return `This changes ${names}, ${kind}`;
  if (use === 'runs' && ignored)
    return `This runs code that reads ${names}, which .sparkignore lists`;
  if (use === 'runs')
    return `This runs code that uses ${names}, ${kind}, and does more than read it`;
  if (ignored) return `This ${use} ${names}, which .sparkignore lists`;
  return `This uses ${names}, ${kind}, in a command that does more than read it`;
}

function secretAsk(
  request: ApprovalRequest,
  tree: CommandTree | null,
  targets: readonly string[],
  reading: boolean,
  inCode = false,
): RailAsk {
  if (targets.length === 0) return SECRET_ASK;
  const changed = changedTargets(request, tree);
  const changes = targets.some((target) => changed.includes(target));
  const use = changes ? 'changes' : inCode ? 'runs' : reading ? 'reads' : 'uses';
  const ignored = targets.every((target) => secretReadAsks(request.roots, target));
  const labels = unique(targets.map((target) => placedLabel(request.roots, request.home, target)));
  const reason = secretReason(shortList(labels), labels.length, use, ignored);
  return { rail: 'secret', reason, paths: [...targets] };
}

function commandRail(
  request: ApprovalRequest,
  files: FileLister,
  reading: boolean,
  wanted: RailsWanted,
  writes: OutsideWriteAsks,
): RailAsk | null {
  const tree = request.command ? commandTree(request.command) : null;
  const secrets = wanted(railRule('secret', reading));
  const net = netFound(request, tree);
  const secretAsked = () => (secrets ? secretRail(request, tree, { files, reading, net }) : null);
  if (!wanted('WriteOutside')) return secretAsked();
  const deleted = outsideDeletes(request, tree, net);
  if (deleted === null) return { rail: 'outside_delete', reason: OUTSIDE_DELETE_REASON, paths: [] };
  if (deleted.length > 0) {
    const reason = outsideDeleteReason(deleted, request.home);
    return { rail: 'outside_delete', reason, paths: deleted };
  }
  const secret = secretAsked();
  if (secret) return secret;
  if (writes === 'none') return null;
  const written = outsideWrites(request, net);
  if (written.known.length > 0) {
    const reason = outsideWriteReason(written.known, request.home);
    return { rail: 'outside_write', reason, paths: written.known };
  }
  const unknownAsks = written.unknown === 'targeted' || writes === 'all';
  if (!written.unknown || !unknownAsks) return null;
  return { rail: 'outside_write', reason: OUTSIDE_WRITE_REASON, paths: [] };
}

interface SecretScan {
  files: FileLister;
  reading: boolean;
  net: Net;
}

function secretRail(
  request: ApprovalRequest,
  tree: CommandTree | null,
  { files, reading, net }: SecretScan,
): RailAsk | null {
  const secrets = secretTargets(request, tree, reading, net);
  if (secrets.length > 0) return secretAsk(request, tree, secrets, reading);
  const reached = secretsReached(request, tree, files, reading);
  return reached ? secretAsk(request, tree, reached.targets, reading, reached.inCode) : null;
}

function redirectRail(
  view: ShellView | null,
  reading: boolean,
  wanted: RailsWanted,
): RailAsk | null {
  const kinds = view?.redirects ?? [];
  if (kinds.includes('secret') && wanted(railRule('secret', reading))) return SECRET_ASK;
  if (!kinds.includes('writes_outside') || !wanted('WriteOutside')) return null;
  return { rail: 'outside_write', reason: OUTSIDE_WRITE_REASON, paths: [] };
}

function editRail(request: ApprovalRequest, wanted: RailsWanted): RailAsk | null {
  if (!wanted('WriteOutside')) return null;
  if (request.kind !== 'edit' && request.toolKind !== 'move') return null;
  const moved = request.toolKind === 'move';
  const outside = request.paths.filter((target) =>
    moved ? leavesProject(request, target) : outsideOf(request)(target),
  );
  if (outside.length === 0) return null;
  const reason = outsideWriteReason(outside, request.home);
  return { rail: 'outside_write', reason, paths: outside };
}

export interface RailFound extends RailAsk {
  rule: RailRuleId;
}

export function alwaysAsk(
  request: ApprovalRequest,
  files: FileLister,
  view: ShellView | null,
  wanted: RailsWanted = EVERY_RAIL,
  writes: OutsideWriteAsks = 'all',
  reading = readsWithoutChanging(request, view),
): RailFound | null {
  const parts = view ? [request, ...partRequests(request, view)] : [request];
  const kept = (asked: RailAsk | null) =>
    asked && !(writes === 'none' && asked.rail === 'outside_write') ? asked : null;
  const found = (asked: RailAsk | null) =>
    asked ? { ...asked, rule: railRule(asked.rail, reading) } : null;
  for (const part of parts) {
    const asked = commandRail(part, files, reading, wanted, writes);
    if (asked) return found(asked);
  }
  return found(kept(redirectRail(view, reading, wanted)) ?? kept(editRail(request, wanted)));
}

export function railAsked(request: ApprovalRequest, asked: RailFound): Decision {
  if (asked.rail === 'outside_write') {
    return { verdict: 'ask', reason: asked.reason, outsideWrite: true };
  }
  if (asked.rail !== 'secret') return { verdict: 'ask', reason: asked.reason };
  const secretFiles = asked.paths.map((target) => placedLabel(request.roots, request.home, target));
  return { verdict: 'ask', reason: asked.reason, secretFiles: [...new Set(secretFiles)] };
}
