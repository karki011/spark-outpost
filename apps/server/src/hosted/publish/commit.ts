import { isSecretPath } from '../../projects/path-policy.ts';
import type { HostedCheckout } from '../checkout/layout.ts';
import { shownPath, type StageLimits } from '../checkout/tar-stage.ts';
import { headOf, stagedCopy, treeOfCopy } from '../checkout/tree-copy.ts';
import { trustedGit, type GitPlace } from '../checkout/trusted-git.ts';
import { identityEnv, type CommitAuthor } from './author.ts';

export const PUSH_FILE_LIMIT = 100 * 1024 * 1024;
const PUBLISH_LIMITS: StageLimits = {
  fileBytes: 1024 * 1024 * 1024,
  totalBytes: 8 * 1024 * 1024 * 1024,
  entries: 500_000,
};
const LFS_POINTER = 'version https://git-lfs.github.com/spec/v1';
const LISTED_MAX = 3;

export class PublishRefusedError extends Error {}

export type Built = { kind: 'nothing' } | { kind: 'commit'; commit: string; head: string | null };

interface Changed {
  status: string;
  path: string;
}

function namesOf(paths: readonly string[]): string {
  const shown = paths.slice(0, LISTED_MAX).map(shownPath).join(', ');
  return paths.length > LISTED_MAX ? `${shown} and ${paths.length - LISTED_MAX} more` : shown;
}

async function changedBetween(place: GitPlace, from: string, to: string): Promise<Changed[]> {
  const output = await trustedGit(place, ['diff-tree', '-r', '-z', '--no-renames', from, to]);
  const parts = output.split('\0').filter(Boolean);
  const changed: Changed[] = [];
  for (let index = 0; index + 1 < parts.length; index += 2) {
    const status = parts[index]!.split(' ').at(-1) ?? '';
    changed.push({ status, path: parts[index + 1]! });
  }
  return changed;
}

async function blobSize(place: GitPlace, spec: string): Promise<number> {
  return Number((await trustedGit(place, ['cat-file', '-s', spec])).trim());
}

async function isLfsPointer(place: GitPlace, head: string, path: string): Promise<boolean> {
  const spec = `${head}:${path}`;
  const size = await blobSize(place, spec).catch(() => 0);
  if (size === 0 || size > 1024) return false;
  const text = await trustedGit(place, ['cat-file', 'blob', spec]).catch(() => '');
  return text.startsWith(LFS_POINTER);
}

async function refusals(
  place: GitPlace,
  head: string | null,
  tree: string,
  changed: readonly Changed[],
): Promise<string | null> {
  const written = changed.filter((change) => change.status !== 'D');
  const secrets = written.filter((change) => isSecretPath(change.path)).map((c) => c.path);
  if (secrets.length > 0) {
    return `Not published: ${namesOf(secrets)} looks like a secret file, so Spark won’t push it. Remove it or ask the agent to.`;
  }
  const large: string[] = [];
  for (const change of written) {
    if ((await blobSize(place, `${tree}:${change.path}`)) > PUSH_FILE_LIMIT)
      large.push(change.path);
  }
  if (large.length > 0) {
    return `Not published: ${namesOf(large)} is over 100 MB, which git hosts refuse.`;
  }
  if (!head) return null;
  const lfs: string[] = [];
  for (const change of changed) {
    if (await isLfsPointer(place, head, change.path)) lfs.push(change.path);
  }
  if (lfs.length > 0) {
    return `Not published: ${namesOf(lfs)} is stored with Git LFS, which hosted runs don’t push.`;
  }
  return null;
}

async function emptyTreeId(place: GitPlace): Promise<string> {
  return (await trustedGit(place, ['hash-object', '-t', 'tree', '--stdin'], { input: '' })).trim();
}

export async function buildCommit(
  checkout: HostedCheckout,
  author: CommitAuthor,
  message: string,
): Promise<Built> {
  const copy = await stagedCopy(checkout, PUBLISH_LIMITS);
  try {
    const head = await headOf(checkout, copy.place);
    const tree = await treeOfCopy(copy, head);
    const before = head ? `${head}^{tree}` : await emptyTreeId(copy.place);
    const changed = await changedBetween(copy.place, before, tree);
    if (changed.length === 0) return { kind: 'nothing' };
    const refused = await refusals(copy.place, head, tree, changed);
    if (refused) throw new PublishRefusedError(refused);
    const parents = head ? ['-p', head] : [];
    const commit = await trustedGit(copy.place, ['commit-tree', tree, ...parents, '-F', '-'], {
      env: identityEnv(author),
      input: message,
    });
    return { kind: 'commit', commit: commit.trim(), head };
  } finally {
    await copy.discard();
  }
}
