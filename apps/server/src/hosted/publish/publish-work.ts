import { chatWorktreeAt, type ChatWorktree } from '../../persistence/chat-worktrees.ts';
import type { Queryable } from '../../persistence/db.ts';
import { isShipBranch } from '../../ship/branch.ts';
import type { HostedCheckout } from '../checkout/layout.ts';
import { trustedGit } from '../checkout/trusted-git.ts';
import { emptyTree } from '../checkout/hosted-git.ts';
import { clonePlace } from '../checkout/create.ts';
import { repositoryOf, type HostedRepository } from '../run-settings.ts';
import { authorOf, type CommitAuthor } from './author.ts';
import { PublishRefusedError } from './commit.ts';
import type { PublishTarget } from './publish-record.ts';

const PROTECTED = ['main', 'master'];

export interface PublishWork {
  record: ChatWorktree;
  repository: HostedRepository;
  author: CommitAuthor;
  base: string;
}

async function remoteDefault(clone: string): Promise<string | null> {
  const ref = await trustedGit(clonePlace(clone), [
    'symbolic-ref',
    '--quiet',
    '--short',
    'refs/remotes/origin/HEAD',
  ]).catch(() => '');
  return ref.trim().replace(/^origin\//, '') || null;
}

async function ownBranch(
  db: Queryable,
  checkout: HostedCheckout,
  prefix: string,
): Promise<ChatWorktree> {
  const record = await chatWorktreeAt(db, checkout.tree);
  const fallback = await (record ? remoteDefault(record.repoRoot) : null);
  const guarded = [...PROTECTED, fallback, record?.baseBranch ?? null];
  if (
    !record ||
    record.inPlace ||
    !record.ownsBranch ||
    !isShipBranch(record.branch, prefix) ||
    guarded.includes(record.branch)
  ) {
    throw new PublishRefusedError('Not published: this run has no branch of its own.');
  }
  const head = await trustedGit({ gitDir: checkout.gitDir, workTree: emptyTree() }, [
    'symbolic-ref',
    '--quiet',
    'HEAD',
  ]).catch(() => '');
  if (head.trim() !== `refs/heads/${record.branch}`) {
    throw new PublishRefusedError('Not published: this run’s checkout is not on its own branch.');
  }
  return record;
}

export async function publishWork(
  db: Queryable,
  checkout: HostedCheckout,
  target: PublishTarget,
  prefix: string,
): Promise<PublishWork> {
  const record = await ownBranch(db, checkout, prefix);
  const repository = target.repository ? repositoryOf(`https://${target.repository}.git`) : null;
  if (!repository || repository.id !== target.repository) {
    throw new PublishRefusedError('Not published: this run’s repository is not one Spark knows.');
  }
  const author = authorOf(target.starter.name, target.starter.email);
  if (!author) {
    throw new PublishRefusedError(
      'Not published: the person who started this run has no email Spark can put on a commit.',
    );
  }
  const base = record.baseBranch ?? (await remoteDefault(record.repoRoot)) ?? 'main';
  return { record, repository, author, base };
}
