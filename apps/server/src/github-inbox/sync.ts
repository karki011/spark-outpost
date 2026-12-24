import { githubInboxSchema, type GithubInbox } from '@spark-outpost/contracts';
import type { GitHubDeps } from '../ship/github/access.ts';
import { gitHubReachability } from '../ship/github/access.ts';
import { inboxWindowDays } from '../persistence/github-inbox.ts';
import { loadGithubInbox, localInboxScope, liveInboxScope } from './load.ts';

export const inboxChange = JSON.stringify({
  kind: 'github_inbox',
  conversationId: null,
  runId: null,
});

export async function savedInbox(deps: GitHubDeps): Promise<GithubInbox | null> {
  const reach = await gitHubReachability(deps);
  if (!reach.saved && !reach.ghLogin) return null;
  const scope = await localInboxScope(deps, reach.ghLogin);
  const { rows } = await deps.db.query<{ snapshot: unknown }>(
    "SELECT snapshot FROM github_inbox_cache WHERE workspace_id=$1 AND scope=$2 AND saved_at>now()-interval '24 hours'",
    [deps.workspaceId, scope],
  );
  const parsed = githubInboxSchema.safeParse(rows[0]?.snapshot);
  if (
    !parsed.success ||
    parsed.data.windowDays !== (await inboxWindowDays(deps.db, deps.workspaceId))
  )
    return null;
  return parsed.data;
}

export function startInboxSync(deps: GitHubDeps, changed: () => void, review: () => void) {
  let stopped = false;
  let running: Promise<void> | undefined;
  let queued = false;
  let lastSaved = 0;
  let last = '';
  let timer: NodeJS.Timeout | undefined;
  let force = false;
  let nextHintAt = 0;
  async function update(refresh: boolean) {
    const inbox = await loadGithubInbox(deps, { refresh: true, reconcile: refresh });
    if (stopped) return;
    const scope = liveInboxScope(deps, inbox.windowDays);
    if (inbox.connected && !scope) return;
    const key = inbox.connected
      ? JSON.stringify([scope, { ...inbox, fetchedAt: null }])
      : 'disconnected';
    if (key === last && Date.now() - lastSaved < 3600000) {
      if (refresh && inbox.connected) review();
      return;
    }
    if (inbox.connected) {
      const stored = { ...inbox, items: inbox.items.map((item) => ({ ...item, bodyPreview: '' })) };
      await deps.db.query(
        `INSERT INTO github_inbox_cache(workspace_id,scope,snapshot) VALUES($1,$2,$3)
 ON CONFLICT(workspace_id) DO UPDATE SET scope=EXCLUDED.scope,snapshot=EXCLUDED.snapshot,saved_at=now()`,
        [deps.workspaceId, scope, JSON.stringify(stored)],
      );
    } else if (last !== 'disconnected') {
      await deps.db.query('DELETE FROM github_inbox_cache WHERE workspace_id=$1', [
        deps.workspaceId,
      ]);
    }
    lastSaved = Date.now();
    if (key !== last) {
      last = key;
      changed();
    }
    if (refresh && inbox.connected) review();
  }
  function run() {
    if (stopped) return;
    if (running) {
      queued = true;
      return;
    }
    const refresh = force;
    force = false;
    if (refresh) nextHintAt = Date.now() + 60000;
    running = update(refresh)
      .catch(() => console.warn('GitHub inbox refresh failed. Will retry.'))
      .finally(() => {
        running = undefined;
        if (queued) {
          queued = false;
          run();
        }
      });
  }
  const interval = setInterval(run, 120000);
  interval.unref();
  run();
  return {
    wake() {
      if (timer || stopped) return;
      timer = setTimeout(
        () => {
          timer = undefined;
          force = true;
          run();
        },
        Math.max(3000, nextHintAt - Date.now()),
      );
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      clearInterval(interval);
      await running;
    },
  };
}
