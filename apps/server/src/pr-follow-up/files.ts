import { z } from 'zod';
import { redactText, type PullFiles } from '@spark-outpost/contracts';
import { trackedPullsOf } from '../persistence/tracked-pulls.ts';
import { isSecretPath } from '../projects/path-policy.ts';
import { connectionsFor, type GitHubDeps } from '../ship/github/access.ts';
import { GitHubApiError, repoPath, type GitHubConnection } from '../ship/github/connection.ts';
import { hostPace } from '../ship/github/guard.ts';
import { GITHUB_PAGE_SIZE } from '../ship/github/pull-reads.ts';

export class PullFilesError extends Error {
  constructor(
    readonly status: 409 | 429,
    message: string,
  ) {
    super(message);
  }
}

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

const revision = z.object({
  head: z.object({ sha: z.string().min(1) }),
  base: z.object({ sha: z.string().min(1) }),
  changed_files: count,
});

function redactPatch(patch: string) {
  return redactText(patch)
    .split('\n')
    .map((line) => (/^[+-]/.test(line) ? line[0] + redactText(line.slice(1)) : line))
    .join('\n');
}

export async function readFilePages(
  connection: Pick<GitHubConnection, 'get'>,
  path: string,
  total?: number | null,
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
        throw new PullFilesError(409, 'Pull request changed while loading. Try again.');
      paths.add(file.filename);
      const secret =
        isSecretPath(file.filename) ||
        (file.previous_filename && isSecretPath(file.previous_filename));
      const limit = Math.min(remaining, MAX_PATCH);
      const redacted =
        !secret && file.patch && file.patch.length <= limit ? redactPatch(file.patch) : null;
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
  if (total != null) return { files, more: total > files.length };
  const next = await connection
    .get(
      `${path}/files?per_page=1&page=${files.length + 1}`,
      pageSchema,
      'checking for more changed files',
    )
    .catch(() => null);
  return { files, more: next === null || next.length > 0 };
}

export async function readSnapshot(connection: Pick<GitHubConnection, 'get'>, path: string) {
  const readRevision = () => connection.get(path, revision, 'checking pull request revision');
  const before = await readRevision();
  const result = await readFilePages(connection, path, before.changed_files);
  const after = await readRevision();
  if (
    before.head.sha !== after.head.sha ||
    before.base.sha !== after.base.sha ||
    (after.changed_files != null &&
      result.files.length !== Math.min(after.changed_files, MAX_PAGES * GITHUB_PAGE_SIZE))
  ) {
    throw new PullFilesError(409, 'Pull request changed while loading. Try again.');
  }
  return { ...result, headSha: after.head.sha, baseSha: after.base.sha };
}

export async function watchedFiles(deps: GitHubDeps, conversationId: string, watchId: string) {
  const watches = await trackedPullsOf(deps.db, deps.workspaceId, conversationId);
  const watch = watches.find((item) => item.id === watchId);
  if (!watch) return null;
  const repo = { host: watch.host, owner: watch.owner, name: watch.repo };
  const connections = await connectionsFor(deps, repo);
  for (const connection of connections) {
    try {
      const paced: Pick<GitHubConnection, 'get'> = {
        get(path, schema, action) {
          const now = (deps.now ?? Date.now)();
          const pace = hostPace(deps.workspaceId, repo.host, now);
          if (pace.low || pace.until > now)
            throw new PullFilesError(429, 'GitHub requests are limited. Try again later.');
          return connection.get(path, schema, action);
        },
      };
      return await readSnapshot(paced, `${repoPath(repo)}/pulls/${watch.number}`);
    } catch (error) {
      if (
        connection === connections.at(-1) ||
        !(error instanceof GitHubApiError) ||
        ![401, 403, 404].includes(error.status)
      )
        throw error;
    }
  }
  return undefined;
}
