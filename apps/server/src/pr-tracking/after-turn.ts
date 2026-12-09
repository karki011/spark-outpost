import type { Db } from '../persistence/db.ts';
import type { GitHubAccess } from '../tasks/agent-pull-request.ts';
import { discoverChatPullRequests } from './discover.ts';

const DISCOVERY_WAIT_MS = 15_000;

interface PushedRun {
  workspace_id: string;
  conversation_id: string;
}

async function pushedRun(db: Db, runId: string): Promise<PushedRun | null> {
  const { rows } = await db.query<PushedRun>(
    `SELECT c.workspace_id, c.id AS conversation_id
     FROM runs r JOIN conversations c ON c.id = r.conversation_id
     WHERE r.id = $1 AND EXISTS (
       SELECT 1 FROM run_commands rc
       WHERE rc.run_id = r.id AND rc.command ~ '\\mgit\\M' AND rc.command ~ '\\mpush\\M'
         AND COALESCE(rc.exit_code, 0) = 0)`,
    [runId],
  );
  return rows[0] ?? null;
}

function givingUpAfter(ms: number, work: Promise<unknown>): Promise<unknown> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export async function discoverAfterPush(
  db: Db,
  github: GitHubAccess | undefined,
  runId: string,
  waitMs = DISCOVERY_WAIT_MS,
): Promise<void> {
  const run = github ? await pushedRun(db, runId) : null;
  if (!github || !run) return;
  const deps = { ...github, db, workspaceId: run.workspace_id };
  await givingUpAfter(waitMs, discoverChatPullRequests(deps, run.conversation_id));
}
