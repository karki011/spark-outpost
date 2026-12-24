import { z } from 'zod';
import { repoKey } from '../projects/repo-identity.ts';
import {
  githubInboxItemSchema,
  githubInboxSchema,
  type GithubInbox,
} from '@spark-outpost/contracts';
import type { GitHubDeps } from '../ship/github/access.ts';
const cachedInbox = githubInboxSchema.extend({
  items: z.array(
    githubInboxItemSchema
      .omit({
        projectId: true,
        folder: true,
        conversationId: true,
        ticket: true,
        unseen: true,
        updatedSinceSeen: true,
        review: true,
        ready: true,
      })
      .extend({
        scoreUnavailable: z.boolean().optional(),
        scores: z.record(z.string(), z.number()).optional(),
        host: z.string(),
        repoId: z.number().nullable(),
      }),
  ),
});

export async function cachedPulls(
  deps: GitHubDeps,
  scope: string,
  days: GithubInbox['windowDays'],
) {
  const { rows } = await deps.db.query<{ snapshot: unknown }>(
    "SELECT snapshot FROM github_inbox_cache WHERE workspace_id=$1 AND scope=$2 AND saved_at>now()-interval '24 hours'",
    [deps.workspaceId, scope],
  );
  const parsed = cachedInbox.safeParse(rows[0]?.snapshot);
  if (!parsed.success || parsed.data.windowDays !== days) return null;
  const repoIds = new Map<string, number>();
  const pulls = parsed.data.items.map(({ repoId, ...pull }) => {
    if (repoId !== null) repoIds.set(repoKey(pull.host, pull.repo), repoId);
    return { ...pull, scoreUnavailable: true };
  });
  return { inbox: parsed.data, pulls, repoIds };
}
