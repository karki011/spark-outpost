import { repoKey } from '../projects/repo-identity.ts';
import type { GithubInbox } from '@spark-outpost/contracts';
import { cachedPulls } from './cached.ts';
import type { GitHubDeps } from '../ship/github/access.ts';
import { gitHubReachability } from '../ship/github/access.ts';
import { inboxWindowDays } from '../persistence/github-inbox.ts';
import {
  loadInboxSnapshot,
  localInboxScope,
  liveInboxScope,
  decorate,
  type Snapshot,
} from './load.ts';

export const inboxChange = JSON.stringify({
  kind: 'github_inbox',
  conversationId: null,
  runId: null,
});

export async function savedInbox(deps: GitHubDeps): Promise<GithubInbox | null> {
  const reach = await gitHubReachability(deps);
  if (!reach.saved && !reach.ghLogin) return null;
  const { key: scope, linked } = await localInboxScope(deps, reach.ghLogin);
  const days = await inboxWindowDays(deps.db, deps.workspaceId);
  if (liveInboxScope(deps, days) === scope) return null;
  const saved = await cachedPulls(deps, scope, days);
  return saved ? { ...saved.inbox, items: await decorate(deps, saved, linked) } : null;
}

export function storedItems(snapshot: Snapshot) {
  return snapshot.pulls.map((pull) => ({
    ...pull,
    bodyPreview: '',
    repoId: snapshot.repoIds.get(repoKey(pull.host, pull.repo)) ?? null,
  }));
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
    const { inbox, snapshot } = await loadInboxSnapshot(deps, {
      refresh: true,
      reconcile: refresh,
    });
    if (stopped) return;
    const scope = snapshot?.key;
    const key = inbox.connected
      ? JSON.stringify([scope, { ...inbox, fetchedAt: null }])
      : 'disconnected';
    if (key === last && Date.now() - lastSaved < 3600000) {
      if (refresh && inbox.connected) review();
      return;
    }
    if (snapshot) {
      const stored = { ...inbox, items: storedItems(snapshot) };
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
    refreshGoals: run,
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
