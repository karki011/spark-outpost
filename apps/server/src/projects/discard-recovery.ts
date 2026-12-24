import { randomUUID } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import type { ApprovalPayload } from '@spark-outpost/contracts';
import type { ApprovalRequest } from '../approvals/decide.ts';
import { argumentWords, commandTree } from '../approvals/command-tree.ts';
import { programName, resolveCommandPath } from '../approvals/commands.ts';
import { toNativePath } from '../approvals/gate-path.ts';
import { gitSubcommand } from '../approvals/git-commands.ts';
import { withoutDataHeredocs } from '../approvals/inline-code.ts';
import { withResolvedVariables } from '../approvals/shell-variables.ts';
import { git, gitChanges, HARNESS_AUTHOR, workingTree } from './snapshot.ts';
import { RevertConflictError } from './run-changes.ts';

export type Recovery = NonNullable<ApprovalPayload['recovery']>;
interface Target {
  folder: string;
  stash: string | null;
}

function discards(name: string, rest: string[]) {
  if (rest.includes('--help')) return false;
  if (name === 'clean')
    return !rest.some((word) => word === '--dry-run' || /^-[dfiqxX]*n/.test(word));
  if (name === 'checkout') return rest.includes('--');
  if (name === 'reset') return rest.includes('--hard');
  if (name === 'stash') return rest[0] === 'drop';
  return name === 'restore';
}

function targets(request: ApprovalRequest): Target[] {
  const command = withResolvedVariables(request).command;
  if (!command || !command.includes('git')) return [];
  const tree = commandTree(withoutDataHeredocs(command));
  const targets: Target[] = [];
  let cwd = request.cwd ?? request.roots[0]?.path;
  for (const program of tree.commands) {
    const tool = programName(program).replace(/\.exe$/i, '');
    const args = argumentWords(tree, program).slice(1);
    if (tool === 'cd' || tool === 'pushd') {
      const dir = args.filter((value) => value !== '--').at(-1) ?? request.home;
      cwd =
        cwd && !/[$`*?[]|^-$/.test(dir) ? resolveCommandPath(dir, cwd, request.home) : undefined;
    }
    if (tool !== 'git') continue;
    const sub = gitSubcommand(args);
    if (!sub || !discards(sub.name, sub.rest)) continue;
    let folder = cwd;
    for (let i = 0; i < args.length - sub.rest.length - 1; i++) {
      const flag = args[i]!;
      if (flag === '-c') {
        i++;
        continue;
      }
      if (flag.startsWith('--git-dir') || flag.startsWith('--work-tree'))
        throw new Error('Explicit Git directories');
      if (!flag.startsWith('-C')) continue;
      const dir = flag.slice(2) || args[++i];
      if (!dir || !folder || /[$`*?[]/.test(dir)) throw new Error('Unknown checkout');
      folder = resolveCommandPath(dir, folder, request.home);
    }
    if (!folder) throw new Error('Unknown checkout');
    const stash =
      sub.name === 'stash'
        ? (sub.rest.slice(1).find((word) => !word.startsWith('-')) ?? 'stash@{0}')
        : null;
    targets.push({ folder: toNativePath(folder), stash });
  }
  return targets;
}

async function checkout(path: string) {
  const root = await git(path, ['rev-parse', '--show-toplevel']);
  return realpath(root.trimEnd());
}

async function save(root: string, stash: string | null): Promise<Recovery | null> {
  const head = (await git(root, ['rev-parse', '--verify', 'HEAD'])).trim();
  const reference = 'refs/spark-outpost/recovery/' + randomUUID();
  if (stash) {
    if (!/^(?:stash@\{\d+\}|\d+|stash)$/.test(stash)) throw new Error('Unexpected stash selector');
    const selector = /^\d+$/.test(stash) ? 'stash@{' + stash + '}' : stash;
    const commit = (await git(root, ['rev-parse', '--verify', selector + '^{commit}'])).trim();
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
  const planned = targets(request);
  if (!planned.length) return [];
  const own = request.roots[0]?.path;
  const primary = own ? await checkout(toNativePath(own)).catch(() => null) : null;
  const result: Recovery[] = [];
  const seen = new Set<string>();
  for (const { folder, stash } of planned) {
    const root = await checkout(folder);
    if (root === primary && !stash) continue;
    const key = JSON.stringify([root, stash]);
    if (seen.has(key)) continue;
    seen.add(key);
    const saved = await save(root, stash);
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
