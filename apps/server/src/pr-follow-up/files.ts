import { z } from 'zod';
import { redactText, type PullFiles } from '@spark-outpost/contracts';
import { trackedPullsOf } from '../persistence/tracked-pulls.ts';
import { isSecretPath } from '../projects/path-policy.ts';
import { connectionsFor, type GitHubDeps } from '../ship/github/access.ts';
import { repoPath, type GitHubConnection } from '../ship/github/connection.ts';
import { GITHUB_PAGE_SIZE } from '../ship/github/pull-reads.ts';

const count = z.number().int().nonnegative().nullish();
const pageSchema = z.array(
  z.object({
    filename: z.string().min(1),
    previous_filename: z.string().nullish(),
    additions: count,
    deletions: count,
    patch: z.string().nullish(),
  }),
);
const MAX_PAGES = 5;
const MAX_PATCH = 40_000;
const PATCH_BUDGET = 1_000_000;

export async function readFilePages(
  connection: Pick<GitHubConnection, 'get'>,
  path: string,
): Promise<PullFiles> {
  const files: PullFiles['files'] = [];
  let remaining = PATCH_BUDGET;
  const paths = new Set<string>();
  for (let page = 1; page <= MAX_PAGES; page++) {
    const batch = await connection.get(
      `${path}/files?per_page=${GITHUB_PAGE_SIZE}&page=${page}`,
      pageSchema,
      'reading changed files',
    );
    for (const file of batch) {
      if (paths.has(file.filename))
        throw new Error('Pull request changed while loading. Refresh to try again.');
      paths.add(file.filename);
      const secret =
        isSecretPath(file.filename) ||
        (file.previous_filename && isSecretPath(file.previous_filename));
      const limit = Math.min(remaining, MAX_PATCH);
      const redacted =
        !secret && file.patch && file.patch.length <= limit ? redactText(file.patch) : null;
      const patch = redacted && redacted.length <= limit ? redacted : null;
      remaining -= patch?.length ?? 0;
      files.push({
        path: file.filename,
        added: file.additions ?? null,
        removed: file.deletions ?? null,
        patch,
      });
    }
    if (batch.length < GITHUB_PAGE_SIZE) return { files, more: false };
  }
  const next = await connection.get(
    `${path}/files?per_page=1&page=${files.length + 1}`,
    pageSchema,
    'checking for more changed files',
  );
  return { files, more: next.length > 0 };
}

export async function watchedFiles(deps: GitHubDeps, conversationId: string, watchId: string) {
  const watches = await trackedPullsOf(deps.db, deps.workspaceId, conversationId);
  const watch = watches.find((item) => item.id === watchId);
  if (!watch) return null;
  const repo = { host: watch.host, owner: watch.owner, name: watch.repo };
  const connections = await connectionsFor(deps, repo);
  for (const connection of connections) {
    try {
      return await readFilePages(connection, `${repoPath(repo)}/pulls/${watch.number}`);
    } catch (error) {
      if (connection === connections.at(-1)) throw error;
    }
  }
  return undefined;
}
