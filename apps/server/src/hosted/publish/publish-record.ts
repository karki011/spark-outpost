import type { HostedPublishChoice } from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';
import type { HostedRole, HostedUser } from '../store.ts';

export type PublishStatus = 'publishing' | 'published' | 'pushed' | 'not_published';

export interface PublishOutcome {
  status: Exclude<PublishStatus, 'publishing'>;
  line: string;
  branch?: string | null | undefined;
  commit?: string | null | undefined;
  pull?: { number: number; url: string } | null | undefined;
  outstanding?: boolean | undefined;
}

export interface HostedPublishRow {
  runId: string;
  status: PublishStatus;
  branch: string | null;
  commit: string | null;
  pullNumber: number | null;
  pullUrl: string | null;
  pullState: string | null;
  line: string;
}

export interface PublishTarget {
  choice: HostedPublishChoice;
  repository: string | null;
  starter: HostedUser;
}

export async function publishTargetOf(
  db: Queryable,
  conversationId: string,
): Promise<PublishTarget | null> {
  const { rows } = await db.query<{
    publish: HostedPublishChoice;
    repository: string | null;
    user_id: string;
    name: string | null;
    email: string | null;
    role: HostedRole;
  }>(
    `SELECT o.publish, o.repository, u.id AS user_id, u.name, u.email, u.role
     FROM hosted_chat_owners o
     JOIN hosted_users u ON u.id = o.user_id WHERE o.conversation_id = $1`,
    [conversationId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    choice: row.publish,
    repository: row.repository,
    starter: { id: row.user_id, name: row.name, email: row.email, role: row.role },
  };
}

export async function setPublishChoice(
  db: Queryable,
  conversationId: string,
  choice: HostedPublishChoice,
): Promise<void> {
  await db.query(`UPDATE hosted_chat_owners SET publish = $2 WHERE conversation_id = $1`, [
    conversationId,
    choice,
  ]);
}

export async function claimPublish(
  db: Queryable,
  runId: string,
  conversationId: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `INSERT INTO hosted_publishes (run_id, conversation_id, status) VALUES ($1, $2, 'publishing')
     ON CONFLICT (run_id) DO NOTHING`,
    [runId, conversationId],
  );
  return rowCount === 1;
}

export async function finishPublish(
  db: Queryable,
  runId: string,
  outcome: PublishOutcome,
): Promise<void> {
  await db.query(
    `UPDATE hosted_publishes SET status = $2, line = $3, branch = $4, commit_sha = $5,
       pull_number = $6, pull_url = $7, pull_state = CASE WHEN $6::int IS NULL THEN NULL ELSE 'open' END,
       outstanding = $8, updated_at = now()
     WHERE run_id = $1 AND status = 'publishing'`,
    [
      runId,
      outcome.status,
      outcome.line.slice(0, 500),
      outcome.branch ?? null,
      outcome.commit ?? null,
      outcome.pull?.number ?? null,
      outcome.pull?.url ?? null,
      outcome.outstanding ?? false,
    ],
  );
}

export async function publishOutstanding(
  db: Queryable,
  conversationId: string,
  runId: string,
): Promise<boolean> {
  const { rows } = await db.query<{ outstanding: boolean }>(
    `SELECT (status = 'publishing' OR outstanding) AS outstanding
     FROM hosted_publishes WHERE conversation_id = $1 AND run_id <> $2
     ORDER BY created_at DESC LIMIT 1`,
    [conversationId, runId],
  );
  return rows[0]?.outstanding ?? false;
}

export async function publishesOf(
  db: Queryable,
  conversationId: string,
): Promise<HostedPublishRow[]> {
  const { rows } = await db.query<{
    run_id: string;
    status: PublishStatus;
    branch: string | null;
    commit_sha: string | null;
    pull_number: number | null;
    pull_url: string | null;
    pull_state: string | null;
    line: string;
  }>(
    `SELECT run_id, status, branch, commit_sha, pull_number, pull_url, pull_state, line
     FROM hosted_publishes WHERE conversation_id = $1 ORDER BY created_at`,
    [conversationId],
  );
  return rows.map((row) => ({
    runId: row.run_id,
    status: row.status,
    branch: row.branch,
    commit: row.commit_sha,
    pullNumber: row.pull_number,
    pullUrl: row.pull_url,
    pullState: row.pull_state,
    line: row.line,
  }));
}
