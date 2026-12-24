import {
  githubInboxSchema,
  githubPullDetailsSchema,
  type GithubPullDetails,
  type GithubInbox,
  type GithubInboxSeenRequest,
} from '@spark-outpost/contracts';
import { request } from '../api/client.ts';

export const githubKeys = {
  inbox: ['github', 'inbox'] as const,
  details: (id: string, headSha: string) => ['github', 'details', id, headSha] as const,
};

export const githubApi = {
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
