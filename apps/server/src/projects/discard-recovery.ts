import { randomUUID } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import type { ApprovalPayload } from '@spark-outpost/contracts';
import type { ApprovalRequest } from '../approvals/decide.ts';
import { toNativePath } from '../approvals/gate-path.ts';
import { targets } from './discard-targets.ts';
import { git, gitChanges, HARNESS_AUTHOR, workingTree } from './snapshot.ts';
import { RevertConflictError } from './run-changes.ts';

export type Recovery = NonNullable<ApprovalPayload['recovery']>;
async function checkout(path: string) {
  const root = await git(path, ['rev-parse', '--show-toplevel']);
  return realpath(root.trimEnd());
}

async function save(root: string, stash: string | null): Promise<Recovery | null> {
  const head = (await git(root, ['rev-parse', '--verify', 'HEAD'])).trim();
  const reference = 'refs/spark-outpost/recovery/' + randomUUID();
  if (stash) {
    const commit = (await git(root, ['rev-parse', '--verify', stash + '^{commit}'])).trim();
    await git(root, ['update-ref', reference, commit]);
    return { root, commit, head, index: head, stash: true, restored: false };
  }
  const index = (await git(root, ['write-tree'])).trim();
  const tree = await workingTree(root);
  const original = (await git(root, ['rev-parse', 'HEAD^{tree}'])).trim();
  if (tree === original && index === original) return null;
  const staged = (
    await git(root, ['commit-tree', index, '-p', head, '-m', 'Spark: saved index'], HARNESS_AUTHOR)
  ).trim();
  const commit = (
    await git(
      root,
      ['commit-tree', tree, '-p', head, '-p', staged, '-m', 'Spark: before discard'],
      HARNESS_AUTHOR,
    )
  ).trim();
  await git(root, ['update-ref', reference, commit]);
  return { root, commit, head, index, stash: false, restored: false };
}

export async function saveBeforeDiscard(request: ApprovalRequest): Promise<Recovery[]> {
  const planned = await targets(request);
  if (!planned.length) return [];
  const own = request.roots[0]?.path;
  const primary = own ? await checkout(toNativePath(own)).catch(() => null) : null;
  const result: Recovery[] = [];
  const seen = new Set<string>();
  const dropped = new Map<string, number[]>();
  for (const { folder, stash } of planned) {
    const root = await checkout(folder);
    if (root === primary && !stash) continue;
    let selector = stash;
    if (stash) {
      const key = (
        await git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
      ).trim();
      const prior = dropped.get(key) ?? [];
      const match = /^(?:stash@\{(\d+)\}|(\d+)|stash)$/.exec(stash);
      if (!match) throw new Error('Unexpected stash selector');
      let index = Number(match[1] ?? match[2] ?? 0);
      for (const removed of prior) if (removed <= index) index++;
      prior.push(index);
      dropped.set(
        key,
        prior.sort((a, b) => a - b),
      );
      selector = 'stash@{' + index + '}';
    } else {
      if (seen.has(root)) continue;
      seen.add(root);
    }
    const saved = await save(root, selector);
    if (saved) result.push(saved);
  }
  return result;
}

export async function restoreDiscard(saved: Recovery): Promise<void> {
  const { root, commit, index, head } = saved;
  if ((await checkout(root)) !== root)
    throw new RevertConflictError('The original checkout moved.');
  if (saved.stash) {
    const stashes = (await git(root, ['stash', 'list', '--format=%H'])).split('\n');
    if (!stashes.includes(commit))
      await git(root, ['stash', 'store', '-m', 'Recovered by Spark', commit]);
    return;
  }
  if ((await git(root, ['rev-parse', 'HEAD'])).trim() !== head)
    throw new RevertConflictError(
      'The checkout changed commits. Return to ' + head + ' before restoring.',
    );
  const current = await workingTree(root);
  const staged = (await git(root, ['write-tree'])).trim();
  const original = await gitChanges(root, head, commit);
  const added = new Set(original.filter((v) => v.change === 'added').map((v) => v.path));
  const paths = new Set(
    [...original, ...(await gitChanges(root, head, index))].map((change) => change.path),
  );
  const changed = async (a: string, b: string) =>
    new Set((await gitChanges(root, a, b)).map((change) => change.path));
  const [work, indexDiff, workNew, stageNew, workFromIndex] = await Promise.all([
    changed(current, commit),
    changed(staged, index),
    changed(current, head),
    changed(staged, head),
    changed(current, index),
  ]);
  const workPaths: string[] = [];
  const stagePaths: string[] = [];
  for (const name of paths) {
    if (
      (work.has(name) && workNew.has(name) && workFromIndex.has(name)) ||
      (indexDiff.has(name) && stageNew.has(name))
    )
      throw new RevertConflictError('New changes in ' + name + '. Save them before restoring.');
    if (work.has(name)) {
      if (
        added.has(name) &&
        !workNew.has(name) &&
        (await lstat(join(root, name)).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error;
          return null;
        }))
      )
        throw new RevertConflictError('Another file now exists at ' + name + '.');
      workPaths.push(name);
    }
    if (indexDiff.has(name)) stagePaths.push(name);
  }
  if (workPaths.length)
    await git(root, [
      '--literal-pathspecs',
      'restore',
      '--worktree',
      '--source=' + commit,
      '--',
      ...workPaths,
    ]);
  if (stagePaths.length)
    await git(root, [
      '--literal-pathspecs',
      'restore',
      '--staged',
      '--source=' + index,
      '--',
      ...stagePaths,
    ]);
}
