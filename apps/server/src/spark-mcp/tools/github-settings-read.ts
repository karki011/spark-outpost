import { workflowStore } from '../../crew-flows/workflow-store.ts';
import { reviewerName, reviewSettings } from '../../github-inbox/review/settings.ts';
import type { Queryable } from '../../persistence/db.ts';
import { inboxWindowDays } from '../../persistence/github-inbox.ts';

export async function githubSettings(db: Queryable, workspaceId: string) {
  const [windowDays, review] = await Promise.all([
    inboxWindowDays(db, workspaceId),
    reviewSettings(db, workspaceId),
  ]);
  const name = review.reviewer
    ? await reviewerName(db, workspaceId, workflowStore(), review.reviewer)
    : null;
  return {
    page: { showPullRequestsFromDays: windowDays },
    autoReview: {
      reviewer: review.reviewer ? { kind: review.reviewer.kind, name } : null,
      defaultLevel: review.reviewer ? review.defaultLevel : 'off',
      repositories: review.repos.map((entry) => ({
        repo: entry.repo,
        level: review.reviewer ? entry.level : 'off',
      })),
      levels: {
        off: 'Not reviewed automatically; Review now keeps the result in Spark.',
        review: 'Reviewed automatically; the result stays in Spark.',
        comment: 'Also may post a review comment and reply on its threads.',
        approve: 'Also may approve; never merges, pushes or requests changes.',
      },
    },
  };
}
