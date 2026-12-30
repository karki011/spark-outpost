import {
  githubLinkedPullListSchema,
  githubReviewListSchema,
  githubReviewLiveSchema,
  githubReviewSchema,
  type GithubLinkedPull,
  type GithubReview,
  type GithubReviewLive,
  type GithubReviewRequest,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../../places/place-connection.ts';
import { apiFor } from '../../places/place-queries.ts';
import type { PlaceConnection } from '../../places/place.ts';

export const reviewKeys = {
  pull: (pull: string) => ['github', 'reviews', pull] as const,
  linked: ['github', 'reviews-linked'] as const,
  live: (id: string) => ['github', 'review-live', id] as const,
};

export function createReviewApi({ request }: PlaceConnection) {
  const start = (body: GithubReviewRequest): Promise<GithubReview> =>
    request(githubReviewSchema, '/github/reviews', { method: 'POST', body: JSON.stringify(body) });

  return {
    list: async (pull: string): Promise<GithubReview[]> => {
      const query = new URLSearchParams({ pull });
      const list = await request(githubReviewListSchema, `/github/reviews?${query.toString()}`);
      return list.reviews;
    },
    linked: async (): Promise<GithubLinkedPull[]> =>
      (await request(githubLinkedPullListSchema, '/github/reviews/linked')).pulls,
    live: (id: string): Promise<GithubReviewLive> =>
      request(githubReviewLiveSchema, `/github/reviews/${encodeURIComponent(id)}/live`),
    request: (pull: string): Promise<GithubReview> => start({ pull }),
    requestLink: (link: string): Promise<GithubReview> => start({ link }),
    stop: (id: string): Promise<GithubReview> =>
      request(githubReviewSchema, `/github/reviews/${encodeURIComponent(id)}/stop`, {
        method: 'POST',
        body: '{}',
      }),
  };
}

export const reviewApi = apiFor(LOCAL_CONNECTION, createReviewApi);
