import { randomUUID } from 'node:crypto';
import { startChat, type TestDb } from './support.ts';

export async function chatWithRun(
  t: TestDb,
  title: string,
  status = 'succeeded',
): Promise<{ conversationId: string; runId: string }> {
  const chat = await startChat(t, title);
  await t.db.query(`UPDATE conversations SET title = $2 WHERE id = $1`, [
    chat.conversationId,
    title,
  ]);
  await t.db.query(`UPDATE runs SET source = 'ui' WHERE id = $1`, [chat.runId]);
  await setRunStatus(t, chat.runId, status);
  return chat;
}

export async function setRunStatus(t: TestDb, runId: string, status: string): Promise<void> {
  await t.db.query(
    `UPDATE runs SET status = $2,
       started_at = CASE WHEN $2 = 'queued' THEN NULL ELSE created_at + interval '2 seconds' END,
       finished_at = CASE WHEN $2 IN ('succeeded', 'failed', 'cancelled', 'outcome_unknown')
         THEN created_at + interval '7 seconds' END
     WHERE id = $1`,
    [runId, status],
  );
}

export async function addRun(
  t: TestDb,
  conversationId: string,
  status: string,
  secondsLater: number,
): Promise<string> {
  const id = randomUUID();
  await t.db.query(
    `INSERT INTO runs (id, conversation_id, provider, status, source, created_at)
     SELECT $1, $2, 'fake', 'queued', 'agent_cycle',
       COALESCE((SELECT max(created_at) FROM runs WHERE conversation_id = $2), now())
         + make_interval(secs => $3)`,
    [id, conversationId, secondsLater],
  );
  await setRunStatus(t, id, status);
  return id;
}

export async function raiseCard(t: TestDb, runId: string, decided = false): Promise<string> {
  const id = randomUUID();
  await t.db.query(
    `INSERT INTO approvals (id, run_id, tool_call_id, kind, title, payload, payload_hash, options,
       status, decided_by, decided_at, created_at)
     VALUES ($1, $2, $3, 'execute', 'Run tests', '{"command":"pnpm test"}', 'sha256:run', '[]',
       CASE WHEN $4 THEN 'allowed' ELSE 'pending' END, CASE WHEN $4 THEN 'user' END,
       CASE WHEN $4 THEN now() END, now() - interval '3 seconds')`,
    [id, runId, `call-${id}`, decided],
  );
  return id;
}

export async function openPullRequest(t: TestDb, conversationId: string, runId: string) {
  await t.db.query(
    `INSERT INTO pr_watches (id, workspace_id, conversation_id, host, owner, repo, number,
       url, branch, opened_run_id)
     VALUES ($1, $2, $3, 'github.com', 'acme', 'widgets', 7,
       'https://github.com/acme/widgets/pull/7', 'spark/x', $4)`,
    [randomUUID(), t.workspaceId, conversationId, runId],
  );
}

export async function keepFiles(t: TestDb, runId: string, files: string[]) {
  await t.db.query(`INSERT INTO task_outcomes (run_id, kept) VALUES ($1, $2::jsonb)`, [
    runId,
    JSON.stringify({ files: files.map((path) => ({ path })) }),
  ]);
}

export async function terminalChat(t: TestDb, state: string): Promise<string> {
  const id = randomUUID();
  await t.db.query(
    `INSERT INTO conversations (id, workspace_id, title, session_type, terminal_provider)
     VALUES ($1, $2, 'Terminal', 'terminal', 'claude')`,
    [id, t.workspaceId],
  );
  await t.db.query(
    `INSERT INTO native_terminal_sessions (id, conversation_id, provider, state, cwd, label,
       waiting_since)
     VALUES ($1, $2, 'claude', $3, '/work', 'Claude',
       CASE WHEN $3 LIKE 'waiting%' THEN now() END)`,
    [randomUUID(), id, state],
  );
  return id;
}

export async function makeAssistantChat(t: TestDb, conversationId: string): Promise<void> {
  await t.db.query(
    `INSERT INTO profiles (workspace_id, assistant_conversation_id) VALUES ($1, $2)
     ON CONFLICT (workspace_id) DO UPDATE SET assistant_conversation_id = $2`,
    [t.workspaceId, conversationId],
  );
}
