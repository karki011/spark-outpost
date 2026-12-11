import { randomUUID } from 'node:crypto';
import type { Db } from '../../apps/server/src/persistence/db.ts';
import { ensureLocalWorkspace } from '../../apps/server/src/persistence/conversations.ts';
import { openTestDb } from './database.ts';

export interface SeedApproval {
  kind: string;
  title: string;
  command?: string;
  paths?: string[];
  diffs?: { path: string; oldText: string | null; newText: string }[];
  plan?: string;
  checkpoint?: Record<string, unknown>;
  payload?: Record<string, unknown>;
  options?: { optionId: string; name: string; kind: string }[];
}

export interface SeedChat {
  id?: string;
  title: string;
  message?: string;
  projectIds?: string[];
  archived?: boolean;
  unread?: boolean;
  run?: { status: string; error?: string; provider?: string; agentMode?: string };
  approval?: SeedApproval;
  approvals?: SeedApproval[];
  minutesAgo?: number;
}

const APPROVAL_OPTIONS = [
  { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
  { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
];

async function insertApproval(
  db: Db,
  run: { id: string },
  approval: SeedApproval,
  seq: number,
): Promise<void> {
  const id = randomUUID();
  const payload = {
    command: approval.command ?? null,
    cwd: null,
    paths: approval.paths ?? [],
    diffs: approval.diffs ?? [],
    truncated: false,
    ...(approval.plan ? { plan: approval.plan } : {}),
    ...(approval.checkpoint ? { checkpoint: approval.checkpoint } : {}),
    ...approval.payload,
  };
  const options = approval.options ?? APPROVAL_OPTIONS;
  const toolCallId = `seed:${id}`;
  const { rows } = await db.query<{ created_at: Date }>(
    `INSERT INTO approvals (id, run_id, tool_call_id, kind, title, payload, payload_hash, options,
       status)
     VALUES ($1, $2, $3, $4, $5, $6, 'sha256:seed', $7, 'pending')
     RETURNING created_at`,
    [
      id,
      run.id,
      toolCallId,
      approval.kind,
      approval.title,
      JSON.stringify(payload),
      JSON.stringify(options),
    ],
  );
  const requested = {
    type: 'CUSTOM',
    name: 'approval_requested',
    value: {
      id,
      runId: run.id,
      toolCallId,
      kind: approval.kind,
      title: approval.title,
      payload,
      payloadHash: 'sha256:seed',
      options,
      status: 'pending',
      reason: null,
      decisionOptionId: null,
      scope: null,
      decidedBy: null,
      decidedAt: null,
      createdAt: rows[0]!.created_at.toISOString(),
      note: null,
    },
  };
  await db.query(`INSERT INTO run_events (run_id, seq, type, payload) VALUES ($1, $2, $3, $4)`, [
    run.id,
    seq,
    requested.type,
    JSON.stringify(requested),
  ]);
}

async function insertApprovals(
  db: Db,
  run: { id: string; conversationId: string },
  approvals: readonly SeedApproval[],
): Promise<void> {
  const started = { type: 'RUN_STARTED', runId: run.id, threadId: run.conversationId };
  await db.query(`INSERT INTO run_events (run_id, seq, type, payload) VALUES ($1, 1, $2, $3)`, [
    run.id,
    started.type,
    JSON.stringify(started),
  ]);
  for (const [index, approval] of approvals.entries()) {
    await insertApproval(db, run, approval, index + 2);
  }
}

function minutesSinceMidnight(): number {
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return (now.getTime() - midnight.getTime()) / 60_000;
}

export function minutesAgoToday(minutesAgo: number, longest: number = minutesAgo): number {
  return minutesAgo * Math.min(1, minutesSinceMidnight() / (longest + 1));
}

export function keptToday(chats: readonly SeedChat[]): SeedChat[] {
  const longest = Math.max(0, ...chats.map((chat) => chat.minutesAgo ?? 0));
  return chats.map((chat) =>
    chat.minutesAgo === undefined
      ? chat
      : { ...chat, minutesAgo: minutesAgoToday(chat.minutesAgo, longest) },
  );
}

export async function seedChats(chats: readonly SeedChat[]): Promise<string[]> {
  const db = openTestDb();
  try {
    const workspaceId = await ensureLocalWorkspace(db);
    const ids: string[] = [];
    const seededAt = Date.now();
    for (const chat of chats) {
      const id = chat.id ?? randomUUID();
      const messageId = randomUUID();
      const updated = new Date(seededAt - (chat.minutesAgo ?? ids.length) * 60_000);
      await db.query(
        `INSERT INTO conversations (id, workspace_id, title, updated_at, archived_at, seen_at)
         VALUES ($1, $2, $3, $4, $5, CASE WHEN $6 THEN NULL ELSE now() - interval '1 second' END)`,
        [
          id,
          workspaceId,
          chat.title,
          updated,
          chat.archived ? updated : null,
          chat.unread ?? false,
        ],
      );
      await db.query(
        `INSERT INTO messages (id, conversation_id, role, content) VALUES ($1, $2, 'user', $3)`,
        [messageId, id, chat.message ?? chat.title],
      );
      for (const [position, projectId] of (chat.projectIds ?? []).entries()) {
        await db.query(
          `INSERT INTO conversation_projects (conversation_id, project_id, position)
           VALUES ($1, $2, $3)`,
          [id, projectId, position],
        );
      }
      if (chat.run) {
        const runId = randomUUID();
        await db.query(
          `INSERT INTO runs (id, conversation_id, user_message_id, provider, status, error,
             started_at, finished_at, agent_mode)
           VALUES ($1, $2, $3, $7, $4, $5, now(), CASE WHEN $6 THEN now() END, $8)`,
          [
            runId,
            id,
            messageId,
            chat.run.status,
            chat.run.error ?? null,
            chat.unread ?? false,
            chat.run.provider ?? 'fake',
            chat.run.agentMode ?? null,
          ],
        );
        const approvals = [...(chat.approval ? [chat.approval] : []), ...(chat.approvals ?? [])];
        if (approvals.length > 0) {
          await insertApprovals(db, { id: runId, conversationId: id }, approvals);
        }
      }
      ids.push(id);
    }
    return ids;
  } finally {
    await db.end();
  }
}

export type SeedPullState = 'open' | 'draft' | 'merged' | 'closed';

export async function seedPull(title: string, state: SeedPullState, number: number): Promise<void> {
  const db = openTestDb();
  try {
    await db.query(
      `INSERT INTO pr_watches (id, workspace_id, conversation_id, host, owner, repo, number,
         url, branch, pr_state, draft)
       SELECT $1, c.workspace_id, c.id, 'github.com', 'acme', 'shop', $3, $4, $5, $6, $7
       FROM conversations c WHERE c.title = $2`,
      [
        randomUUID(),
        title,
        number,
        `https://github.com/acme/shop/pull/${number}`,
        `spark/pull-${number}`,
        state === 'draft' ? 'open' : state,
        state === 'draft',
      ],
    );
  } finally {
    await db.end();
  }
}

export async function seedCampConversation(projectId: string, chatId: string): Promise<void> {
  const db = openTestDb();
  try {
    await db.query('UPDATE conversations SET pinned_at = now() WHERE id = $1', [chatId]);
    await db.query('UPDATE projects SET camp_conversation_id = $2 WHERE id = $1', [
      projectId,
      chatId,
    ]);
  } finally {
    await db.end();
  }
}

export async function notifyChanged(kind: string, conversationId: string): Promise<void> {
  const db = openTestDb();
  try {
    await db.query(`SELECT pg_notify('changes', $1)`, [
      JSON.stringify({ kind, conversationId, runId: null }),
    ]);
  } finally {
    await db.end();
  }
}

export async function seedApproval(
  conversationId: string,
  approval: SeedApproval,
): Promise<string> {
  const db = openTestDb();
  try {
    const { rows } = await db.query<{ id: string; seq: number }>(
      `UPDATE runs r SET status = 'awaiting_approval'
       WHERE r.id = (SELECT id FROM runs WHERE conversation_id = $1 AND parent_run_id IS NULL
                     ORDER BY created_at DESC LIMIT 1)
       RETURNING r.id,
         (SELECT COALESCE(max(seq), 0) + 1 FROM run_events WHERE run_id = r.id)::int AS seq`,
      [conversationId],
    );
    const run = rows[0]!;
    await insertApproval(db, run, approval, run.seq);
    const created = await db.query<{ id: string }>(
      'SELECT id FROM approvals WHERE run_id = $1 ORDER BY created_at DESC LIMIT 1',
      [run.id],
    );
    await db.query(`SELECT pg_notify('changes', $1)`, [
      JSON.stringify({ kind: 'approval', conversationId, runId: run.id }),
    ]);
    return created.rows[0]!.id;
  } finally {
    await db.end();
  }
}
