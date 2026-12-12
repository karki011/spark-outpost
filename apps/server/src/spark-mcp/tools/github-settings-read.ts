import { GITHUB_REVIEW_ON_LIMIT } from '@spark-outpost/contracts';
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
    reviews: {
      reviewAutomatically: review.autoReview,
      reviewWith: review.reviewer ? { kind: review.reviewer.kind, name } : null,
      switchedOnLimit: GITHUB_REVIEW_ON_LIMIT,
      repositories: review.repos.map((entry) => ({ repo: entry.repo, on: entry.on })),
      notes: [
        'A switched-on repository is reviewed automatically while Review automatically is on, and its reviewer may post on the pull request under review.',
        'Repositories of linked projects that are not listed here are switched off.',
        'What the reviewer posts, if anything, follows its own instructions; it never merges, pushes or requests changes.',
      ],
    },
  };
}
