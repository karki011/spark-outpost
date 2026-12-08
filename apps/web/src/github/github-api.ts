import {
  githubInboxSchema,
  githubPullDetailsSchema,
  githubRepoPinsSchema,
  type GithubRepoPins,
  type GithubPullDetails,
  type GithubInbox,
  type GithubInboxSeenRequest,
  type GithubInboxWindowDays,
} from '@spark-outpost/contracts';
import { request } from '../api/client.ts';

export const githubKeys = {
  inbox: ['github', 'inbox'] as const,
  repoPins: ['github', 'repo-pins'] as const,
  details: (id: string, headSha: string) => ['github', 'details', id, headSha] as const,
};

export const githubApi = {
  inbox: (refresh = false): Promise<GithubInbox> =>
    request(githubInboxSchema, refresh ? '/github/inbox?refresh=1' : '/github/inbox'),
  details: (id: string): Promise<GithubPullDetails> =>
    request(githubPullDetailsSchema, `/github/inbox/details?id=${encodeURIComponent(id)}`),
  seen: (body: GithubInboxSeenRequest): Promise<GithubInbox> =>
    request(githubInboxSchema, '/github/inbox/seen', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  repoPins: (): Promise<GithubRepoPins> => request(githubRepoPinsSchema, '/github/repo-pins'),
  saveRepoPins: (repos: readonly string[]): Promise<GithubRepoPins> =>
    request(githubRepoPinsSchema, '/github/repo-pins', {
      method: 'PUT',
      body: JSON.stringify({ repos }),
    }),
  window: (windowDays: GithubInboxWindowDays): Promise<GithubInbox> =>
    request(githubInboxSchema, '/github/inbox/window', {
      method: 'PUT',
      body: JSON.stringify({ windowDays }),
    }),
};
