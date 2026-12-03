import { access, readdir } from 'node:fs/promises';
import path from 'node:path';
import { inTempDir } from '../approvals/temp-dirs.ts';
import { mainWorktree, projectMains } from '../crew-flows/pr-checkout.ts';
import { guardCheckout } from '../hosted/agent-user.ts';
import { primaryChatWorktree } from '../persistence/chat-worktrees.ts';
import type { Queryable } from '../persistence/db.ts';
import type { Watch } from '../persistence/pr-watches.ts';
import { saveRoundPlace, sparkMadePlaces, type RoundPlace } from '../persistence/round-places.ts';
import { getTaskShip } from '../persistence/task-ships.ts';
import { checkedOut, remoteRepo, sameRepo } from '../pr-tracking/chat-repos.ts';
import { isBranchName } from '../pr-tracking/pushed-branches.ts';
import { git } from '../projects/snapshot.ts';
import { cloneMatchingDependencies } from '../projects/worktree-deps.ts';
import { WORKTREES_DIR, excludeSparkDir, repoTop } from '../projects/worktrees.ts';
import { branchTip, pickRemote, remotes, runGit } from '../ship/git.ts';

const FOLDER_PREFIX = 'follow-';
const FETCH_MS = 60_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const OPENED_BY_CHAT: ReadonlySet<Watch['openedVia']> = new Set(['ship', 'agent']);

export type Placed = { kind: 'placed'; place: RoundPlace } | { kind: 'lost'; line: string };

export type PrepareCheckout = (from: string, copy: string) => Promise<unknown>;

export interface PlaceOptions {
  prepare?: PrepareCheckout | undefined;
  scratch?: ((folder: string) => boolean) | undefined;
}

export function lostBranchLine(branch: string): string {
  return `This chat's worktree isn't on ${branch}. Check out ${branch} there and Spark follows up again.`;
}

export function heldElsewhereLine(branch: string, folder: string): string {
  return `${branch} is checked out in ${folder}, a folder Spark doesn't work in. Switch that folder to another branch or remove it, and Spark follows up again.`;
}

export function leftDirtyLine(branch: string, folder: string): string {
  return `Spark's checkout for this pull request (${folder}) is no longer on ${branch} and has uncommitted changes. Commit or discard them there, and Spark follows up again.`;
}

export function unfetchedLine(branch: string): string {
  return `Spark couldn't fetch ${branch} to work on it. Check the connection, then ask Spark for another round.`;
}

export function roundFolder(main: string, watchId: string): string {
  return path.join(main, WORKTREES_DIR, `${FOLDER_PREFIX}${watchId}`);
}

const placed = (place: RoundPlace): Placed => ({ kind: 'placed', place });
const lost = (line: string): Placed => ({ kind: 'lost', line });

async function maybe<T>(work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch {
    return null;
  }
}

async function chatRoots(db: Queryable, conversationId: string): Promise<string[]> {
  const { rows } = await db.query<{ root: string }>(
    `SELECT COALESCE(cw.path, p.root_path) AS root FROM conversation_projects cp
     JOIN projects p ON p.id = cp.project_id
     LEFT JOIN chat_worktrees cw ON cw.conversation_id = cp.conversation_id
      AND cw.project_id = cp.project_id AND cw.removed_at IS NULL AND NOT cw.in_place
     WHERE cp.conversation_id = $1 ORDER BY cp.position, cp.created_at`,
    [conversationId],
  );
  return rows.map((row) => row.root);
}

async function homeRoot(db: Queryable, watch: Watch): Promise<string | null> {
  const wanted = { host: watch.host, owner: watch.owner, name: watch.repo };
  for (const root of await chatRoots(db, watch.conversationId)) {
    const repo = await maybe(() => remoteRepo(root, null));
    if (repo && sameRepo(repo, wanted)) return root;
  }
  return null;
}

export async function unmatchedRoot(db: Queryable, watch: Watch): Promise<string | null> {
  const worktree = await primaryChatWorktree(db, watch.conversationId);
  const ship = watch.taskId ? await getTaskShip(db, watch.taskId) : null;
  const root =
    worktree?.branch === watch.branch ? worktree.path : (ship?.rootPath ?? worktree?.path ?? null);
  if (!root || root !== worktree?.path) return root;
  return (await checkedOut(root)) === watch.branch ? root : null;
}

interface LinkedWorktree {
  path: string;
  branch: string | null;
}

export function parseWorktrees(listed: string): LinkedWorktree[] {
  return listed
    .split('\n\n')
    .map((block) => block.split('\n'))
    .flatMap((lines) => {
      const folder = lines.find((line) => line.startsWith('worktree '));
      if (!folder) return [];
      const branch = lines.find((line) => line.startsWith('branch refs/heads/'));
      return [
        {
          path: folder.slice('worktree '.length),
          branch: branch ? branch.slice('branch refs/heads/'.length) : null,
        },
      ];
    });
}

async function holderOf(main: string, branch: string): Promise<string | null> {
  await maybe(() => git(main, ['worktree', 'prune']));
  const listed = await git(main, ['worktree', 'list', '--porcelain']);
  return parseWorktrees(listed).find((entry) => entry.branch === branch)?.path ?? null;
}

async function localBranch(main: string, home: string, branch: string): Promise<boolean> {
  if (await branchTip(main, branch)) return true;
  const remote = (await pickRemote(home, branch))?.name ?? 'origin';
  const tracking = `refs/remotes/${remote}/${branch}`;
  const fetched = await runGit(
    main,
    ['fetch', '--quiet', '--no-tags', remote, `+refs/heads/${branch}:${tracking}`],
    FETCH_MS,
  );
  if (fetched.code !== 0) return false;
  return (await runGit(main, ['branch', '--quiet', branch, tracking])).code === 0;
}

export function shippedFrom(folder: string, place: Pick<RoundPlace, 'path' | 'root'>): boolean {
  return folder === place.path || folder === place.root;
}

export async function roundRemote(
  root: string,
  branch: string,
  shipped: string | null,
): Promise<string> {
  const tracked = await runGit(root, ['config', '--get', `branch.${branch}.remote`]);
  const named = tracked.code === 0 ? tracked.stdout.trim() : '';
  const known = new Set((await remotes(root)).map((remote) => remote.name));
  const usable = [named, shipped].find((name) => name && known.has(name));
  return usable || (await pickRemote(root, branch))?.name || 'origin';
}

async function exists(target: string): Promise<boolean> {
  return access(target).then(
    () => true,
    () => false,
  );
}

async function clean(folder: string): Promise<boolean> {
  const status = await runGit(folder, ['status', '--porcelain']);
  return status.code === 0 && status.stdout.trim() === '';
}

async function removeFolder(main: string, folder: string): Promise<boolean> {
  await maybe(() => git(main, ['worktree', 'remove', folder]));
  await maybe(() => git(main, ['worktree', 'prune']));
  return !(await exists(folder));
}

const cloneDependencies: PrepareCheckout = (from, copy) =>
  cloneMatchingDependencies(from, copy, { root: from });

async function makeCheckout(watch: Watch, home: string, options: PlaceOptions): Promise<Placed> {
  const prepare = options.prepare ?? cloneDependencies;
  const scratch = options.scratch ?? inTempDir;
  const main = await mainWorktree(home);
  const inside = path.relative(await repoTop(home), home);
  const folder = roundFolder(main, watch.id);
  const holder = await holderOf(main, watch.branch);
  if (holder && path.resolve(holder) === path.resolve(folder)) {
    return placed({ path: path.join(folder, inside), root: home, main });
  }
  if (holder && scratch(holder)) {
    return placed({ path: path.join(holder, inside), root: home, main: null });
  }
  if (holder) return lost(heldElsewhereLine(watch.branch, holder));
  if (!(await localBranch(main, home, watch.branch))) return lost(unfetchedLine(watch.branch));
  await maybe(() => excludeSparkDir(main));
  if (await exists(folder)) {
    const removed = (await clean(folder)) && (await removeFolder(main, folder));
    if (!removed) return lost(leftDirtyLine(watch.branch, folder));
  }
  await git(main, ['worktree', 'add', '--quiet', folder, watch.branch]);
  await guardCheckout(folder);
  await maybe(() => prepare(home, path.join(folder, inside)));
  return placed({ path: path.join(folder, inside), root: home, main });
}

async function find(db: Queryable, watch: Watch, options: PlaceOptions): Promise<Placed> {
  const home = await homeRoot(db, watch);
  if (!home) {
    const root = await unmatchedRoot(db, watch);
    return root ? placed({ path: root, root, main: null }) : lost(lostBranchLine(watch.branch));
  }
  if ((await checkedOut(home)) === watch.branch) {
    return placed({ path: home, root: home, main: null });
  }
  if (!OPENED_BY_CHAT.has(watch.openedVia) || !isBranchName(watch.branch)) {
    return lost(lostBranchLine(watch.branch));
  }
  try {
    return await makeCheckout(watch, home, options);
  } catch (error) {
    console.error(`Could not check out ${watch.branch} for a follow-up round`, error);
    return lost(unfetchedLine(watch.branch));
  }
}

export async function placeRound(
  db: Queryable,
  watch: Watch,
  options: PlaceOptions = {},
): Promise<Placed> {
  const found = await find(db, watch, options);
  await saveRoundPlace(db, watch.id, found.kind === 'placed' ? found.place : null);
  return found;
}

async function leftFolders(main: string): Promise<string[]> {
  const entries = await readdir(path.join(main, WORKTREES_DIR)).catch(() => []);
  return entries
    .filter((name) => name.startsWith(FOLDER_PREFIX))
    .map((name) => name.slice(FOLDER_PREFIX.length))
    .filter((id) => UUID.test(id));
}

async function liveRounds(db: Queryable, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { rows } = await db.query<{ id: string }>(
    `SELECT substr(route->>'resumeKey', 14) AS id FROM runs
     WHERE source = 'pr_follow_up' AND status IN ('queued', 'running', 'awaiting_approval')
       AND substr(route->>'resumeKey', 14) = ANY($1::text[])`,
    [ids],
  );
  return new Set(rows.map((row) => row.id));
}

async function openWatches(db: Queryable, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { rows } = await db.query<{ id: string }>(
    "SELECT id::text FROM pr_watches WHERE id = ANY($1::uuid[]) AND pr_state = 'open'",
    [ids],
  );
  return new Set([...rows.map((row) => row.id), ...(await liveRounds(db, ids))]);
}

async function sweepEnded(db: Queryable): Promise<number> {
  let removed = 0;
  const places = await sparkMadePlaces(db);
  const live = await liveRounds(
    db,
    places.map((entry) => entry.id),
  );
  for (const { id, open, place } of places) {
    if (open || live.has(id) || !place.main) continue;
    const folder = roundFolder(place.main, id);
    if ((await exists(folder)) && !(await removeFolder(place.main, folder))) continue;
    await saveRoundPlace(db, id, null);
    removed += 1;
  }
  return removed;
}

async function sweepUnclaimed(db: Queryable): Promise<number> {
  let removed = 0;
  for (const main of await projectMains(db)) {
    const ids = await leftFolders(main);
    const open = await openWatches(db, ids);
    const kept = new Set((await sparkMadePlaces(db)).map((entry) => entry.id));
    for (const id of ids) {
      if (open.has(id) || kept.has(id)) continue;
      const folder = roundFolder(main, id);
      if (await removeFolder(main, folder)) removed += 1;
    }
  }
  return removed;
}

const SWEEP_EVERY_MS = 10 * 60 * 1000;
let sweptAt = 0;

export async function sweepRoundCheckouts(db: Queryable, now = Date.now()): Promise<number> {
  if (now - sweptAt < SWEEP_EVERY_MS) return 0;
  sweptAt = now;
  return (await sweepEnded(db)) + (await sweepUnclaimed(db));
}
