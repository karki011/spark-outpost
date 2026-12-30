import {
  githubInboxSchema,
  githubPullDetailsSchema,
  type GithubPullDetails,
  type GithubInbox,
  type GithubInboxSeenRequest,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const githubKeys = {
  inbox: ['github', 'inbox'] as const,
  details: (id: string, headSha: string) => ['github', 'details', id, headSha] as const,
};

export function createGithubInboxApi({ request }: PlaceConnection) {
  return {
    inbox: (refresh = false): Promise<GithubInbox> =>
      request(githubInboxSchema, refresh ? '/github/inbox?refresh=1' : '/github/inbox?local=1'),
    details: (id: string): Promise<GithubPullDetails> =>
      request(githubPullDetailsSchema, `/github/inbox/details?id=${encodeURIComponent(id)}`),
    seen: (body: GithubInboxSeenRequest): Promise<GithubInbox> =>
      request(githubInboxSchema, '/github/inbox/seen', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
  };
}

export const githubApi = apiFor(LOCAL_CONNECTION, createGithubInboxApi);
