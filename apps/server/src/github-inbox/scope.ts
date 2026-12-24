import type { RemoteRepo } from '../ship/remote.ts';
import type { GitHubConnection } from '../ship/github/connection.ts';
import { gitHubToken } from '../persistence/github-tokens.ts';
import { appConnection } from '../persistence/github-app.ts';
import {
  accountConnection,
  connectionsFor,
  cachedGhConnection,
  type GitHubDeps,
  gitHubReachability,
} from '../ship/github/access.ts';

export async function accountScope(deps: GitHubDeps, cli?: string | null) {
  const [token, app] = await Promise.all([
    gitHubToken(deps.db, deps.workspaceId),
    appConnection(deps.db, deps.workspaceId),
  ]);
  return JSON.stringify([
    cli === undefined ? (await gitHubReachability(deps)).ghLogin : cli,
    token?.login,
    token?.validatedAt,
    app?.login,
    app?.generation,
    app?.state,
    app?.repos,
  ]);
}

export async function reviewConnections(
  deps: GitHubDeps,
  repos: readonly RemoteRepo[],
): Promise<Map<string, GitHubConnection[]>> {
  const byHost = new Map<string, GitHubConnection[]>();
  for (const entry of repos) {
    if (byHost.has(entry.host)) continue;
    const found = await connectionsFor(deps, entry).catch(() => []);
    const widestFirst = [
      ...found.filter((connection) => connection.method !== 'app'),
      ...found.filter((connection) => connection.method === 'app'),
    ];
    if (widestFirst.length > 0) byHost.set(entry.host, widestFirst);
  }
  const account = await accountConnection(deps).catch(() => null);
  if (account && !byHost.has(account.host)) {
    const cli =
      account.method === 'token'
        ? await cachedGhConnection(deps, account.host).catch(() => null)
        : null;
    byHost.set(account.host, cli ? [account, cli] : [account]);
  }
  return byHost;
}
