import {
  githubReviewSettingsSchema,
  type GithubReviewSettings,
  type GithubReviewSettingsUpdate,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const reviewSettingsKey = ['github', 'review-settings'] as const;

export function createReviewSettingsApi({ request }: PlaceConnection) {
  return {
    get: (): Promise<GithubReviewSettings> =>
      request(githubReviewSettingsSchema, '/github/review-settings'),
    save: (body: GithubReviewSettingsUpdate): Promise<GithubReviewSettings> =>
      request(githubReviewSettingsSchema, '/github/review-settings', {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
  };
}

export const reviewSettingsApi = apiFor(LOCAL_CONNECTION, createReviewSettingsApi);
