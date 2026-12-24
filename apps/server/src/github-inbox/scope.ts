import type { GitHubDeps } from '../ship/github/access.ts';
import { gitHubToken } from '../persistence/github-tokens.ts';
import { appConnection } from '../persistence/github-app.ts';
import { gitHubReachability } from '../ship/github/access.ts';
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
