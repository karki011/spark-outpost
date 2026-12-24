import { WebSocket } from 'ws';
import { z } from 'zod';
import type { Queryable } from '../persistence/db.ts';
import { hostPace } from '../ship/github/guard.ts';
import { POLL_CHANNEL } from './refresh.ts';

const hintSchema = z.strictObject({
  repoId: z.string(),
  delivery: z.string().regex(/^[0-9a-f]{64}$/),
  numbers: z.array(z.int().positive().max(2147483647)).max(100),
  sha: z
    .string()
    .regex(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/)
    .optional(),
});

function settings(env: NodeJS.ProcessEnv) {
  const url = URL.parse(env.SPARK_GITHUB_GATEWAY_URL ?? '');
  const token = env.SPARK_GITHUB_GATEWAY_TOKEN;
  const repoId = env.SPARK_GITHUB_GATEWAY_REPO_ID;
  const repo = env.SPARK_GITHUB_GATEWAY_REPO;
  if (env.SPARK_DEPLOYMENT && env.SPARK_DEPLOYMENT !== 'local') return null;
  if (!url || url.username || url.password || url.search || url.hash) return null;
  if (
    url.protocol !== 'wss:' &&
    !(url.protocol === 'ws:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname))
  )
    return null;
  if (!['/', '/v1/events'].includes(url.pathname)) return null;
  if (!token || !/^[a-zA-Z0-9_-]{32,128}$/.test(token)) return null;
  if (!repoId || !/^[1-9]\d{0,19}$/.test(repoId)) return null;
  if (!repo || !/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(repo)) return null;
  return { url: new URL('/v1/events', url), token, repoId, repo: repo.toLowerCase() };
}

async function reconcile(db: Queryable, repo: string, numbers: number[] | null, shas: string[]) {
  const { rows } = await db.query<{ id: string }>("SELECT id FROM workspaces WHERE slug='local'");
  const workspace = rows[0]?.id;
  if (!workspace) return;
  const now = Date.now();
  const pace = hostPace(workspace, 'github.com', now);
  if (pace.low || pace.until > now) return Math.max(2000, pace.until - now);
  await db.query(
    `WITH due AS (
      UPDATE pr_watches w SET next_poll_at=LEAST(next_poll_at,GREATEST(now(),gateway_defer_until)),
        gateway_generation=gateway_generation+1
      WHERE workspace_id=$5
        AND host='github.com' AND lower(owner || '/' || repo)=$1
        AND ($2::int[] IS NULL OR number=ANY($2::int[]) OR head_sha=ANY($3::text[]))
        AND follow_up AND phase IN ('watching','needs_you')
        AND (rate_limit_until IS NULL OR rate_limit_until <= now())
        AND NOT EXISTS (SELECT 1 FROM profiles p WHERE p.workspace_id=w.workspace_id
          AND (p.spark_paused_at IS NOT NULL OR NOT p.pr_follow_up))
        AND EXISTS (SELECT 1 FROM conversations c WHERE c.id=w.conversation_id
          AND c.workspace_id=w.workspace_id AND c.archived_at IS NULL)
      RETURNING id
    ) SELECT pg_notify('changes','{"kind":"github_hint","conversationId":null,"runId":null}'),
 CASE WHEN EXISTS(SELECT 1 FROM due) THEN pg_notify($4,'') END`,
    [repo, numbers, shas, POLL_CHANNEL, workspace],
  );
}

export function startGithubGateway(db: Queryable, env: NodeJS.ProcessEnv = process.env) {
  const config = settings(env);
  if (!config) return null;
  const { repo, url, token, repoId } = config;
  let stopped = false;
  let socket: WebSocket | undefined;
  let retry: NodeJS.Timeout | undefined;
  let heartbeat: NodeJS.Timeout | undefined;
  let batch: NodeJS.Timeout | undefined;
  let backoff = 1000;
  const seen = new Set<string>();
  const numbers = new Set<number>();
  const shas = new Set<string>();
  let pending: Promise<void> | undefined;
  let full = false;

  let pacingDelay = 2000;
  function schedule(delay = 250) {
    if (batch || pending || stopped) return;
    batch = setTimeout(flush, delay);
  }

  function flush() {
    batch = undefined;
    if (stopped || pending) return;
    const all = full;
    const pulls = [...numbers];
    const commits = [...shas];
    full = false;
    numbers.clear();
    shas.clear();
    let delay = 250;
    pending = reconcile(db, repo, all ? null : pulls, commits)
      .then((wait) => {
        if (!wait) {
          pacingDelay = 2000;
          return;
        }
        delay = Math.max(wait, pacingDelay);
        pacingDelay = Math.min(60000, pacingDelay * 2);
        if (all || pulls.length + numbers.size > 1024 || commits.length + shas.size > 1024)
          full = true;
        if (!full) {
          for (const number of pulls) numbers.add(number);
          for (const sha of commits) shas.add(sha);
        }
      })
      .catch(() => console.warn('GitHub gateway refresh failed. Regular PR checks will continue.'))
      .finally(() => {
        pending = undefined;
        if (full || numbers.size || shas.size) schedule(delay);
      });
  }

  function connect() {
    if (stopped) return;
    const ws = new WebSocket(url, {
      headers: { Authorization: 'Bearer ' + token },
      handshakeTimeout: 10000,
      maxPayload: 8192,
      perMessageDeflate: false,
    });
    socket = ws;
    let alive = true;
    ws.on('open', () => {
      if (stopped) return;
      full = true;
      schedule();
      heartbeat = setInterval(() => {
        if (!alive) return ws.terminate();
        if (ws.readyState !== WebSocket.OPEN) return;
        alive = false;
        ws.ping();
      }, 60000);
    });
    ws.on('pong', () => {
      alive = true;
      backoff = 1000;
    });
    ws.on('message', (data, binary) => {
      if (stopped || binary) return;
      let value: unknown;
      try {
        value = JSON.parse(data.toString());
      } catch {
        return;
      }
      const hint = hintSchema.safeParse(value).data;
      if (!hint || hint.repoId !== repoId || seen.has(hint.delivery)) return;
      if (!hint.numbers.length && !hint.sha) return;
      if (seen.size >= 2048) seen.delete(seen.values().next().value!);
      seen.add(hint.delivery);
      if (full) return;
      for (const number of hint.numbers) if (numbers.size < 1024) numbers.add(number);
      if (hint.sha && shas.size < 1024) shas.add(hint.sha);
      schedule();
    });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      clearInterval(heartbeat);
      if (stopped) return;
      retry = setTimeout(connect, backoff + Math.floor(Math.random() * 1000));
      backoff = Math.min(backoff * 2, 60000);
    });
  }
  connect();
  return {
    async stop() {
      stopped = true;
      clearTimeout(retry);
      clearInterval(heartbeat);
      clearTimeout(batch);
      socket?.terminate();
      await pending;
    },
  };
}
