import type { PlanEntry, ReasoningText, RunEvent, RunStatus } from '@spark-outpost/contracts';
import { writeArtifact, type ArtifactWrite } from './artifacts.ts';
import { applyAutoTitle } from './auto-title.ts';
import { withTransaction, type Db, type DbClient, type Queryable } from './db.ts';
import type { Lease } from './jobs.ts';
import { LeaseLostError } from '../run-store/run-store.ts';

export { LeaseLostError };

export const STEP_NOT_INTERRUPTED = `e.payload #>> '{metadata,spark,interrupted}' IS DISTINCT FROM 'true'`;

export interface RunTransition {
  status: RunStatus;
  error?: string;
}

export interface AgentMessageRef {
  id: string;
  fingerprint: string;
}

export interface AssistantMessageRecord {
  id: string;
  content: string;
  finalReply?: string | null;
  agentMessages?: readonly AgentMessageRef[];
}

export interface AppendOptions {
  transition?: RunTransition;
  assistantMessage?: AssistantMessageRecord;
  artifact?: ArtifactWrite;
  todo?: readonly PlanEntry[];
  expectExpired?: boolean;
  bestEffort?: boolean;
}

const finalStatuses = new Set<RunStatus>(['succeeded', 'failed', 'cancelled', 'outcome_unknown']);

function jobStatusFor(status: RunStatus): 'done' | 'failed' {
  return status === 'succeeded' || status === 'cancelled' ? 'done' : 'failed';
}

export async function appendRunEvent(
  db: Db,
  lease: Lease,
  event: RunEvent,
  options: AppendOptions = {},
): Promise<number> {
  return appendRunEvents(db, lease, [event], options);
}

export async function appendRunEvents(
  db: Db,
  lease: Lease,
  events: readonly RunEvent[],
  options: AppendOptions = {},
): Promise<number> {
  if (isPlainAppend(events, options)) {
    return appendHeldEvents(db, lease, events, options.expectExpired ?? false);
  }
  return withTransaction(db, async (client) => {
    await assertLeaseHeld(client, lease, options.expectExpired ?? false);
    const seq = await insertRunEvents(client, lease.runId, events);
    if (options.assistantMessage) {
      await insertAssistantMessage(client, lease.runId, options.assistantMessage);
    }
    if (options.artifact) {
      await writeArtifact(client, lease.runId, options.artifact);
    }
    if (options.todo) {
      await client.query('UPDATE runs SET todo = $2 WHERE id = $1', [
        lease.runId,
        JSON.stringify(options.todo),
      ]);
    }
    if (options.transition) {
      await applyTransition(client, lease, options.transition);
    }
    await client.query(`SELECT pg_notify('run_events', $1)`, [lease.runId]);
    return seq;
  });
}

function isPlainAppend(events: readonly RunEvent[], options: AppendOptions): boolean {
  if (events.length === 0) return false;
  return !options.assistantMessage && !options.artifact && !options.todo && !options.transition;
}

const SEQ_CONFLICT_ATTEMPTS = 20;
const UNIQUE_VIOLATION = '23505';

function isSeqConflict(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === UNIQUE_VIOLATION;
}

async function appendHeldEvents(
  db: Db,
  lease: Lease,
  events: readonly RunEvent[],
  expectExpired: boolean,
): Promise<number> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await insertHeldEvents(db, lease, events, expectExpired);
    } catch (error) {
      if (!isSeqConflict(error) || attempt >= SEQ_CONFLICT_ATTEMPTS) throw error;
    }
  }
}

async function insertHeldEvents(
  db: Db,
  lease: Lease,
  events: readonly RunEvent[],
  expectExpired: boolean,
): Promise<number> {
  const { rows } = await db.query<{ seq: number }>(
    `WITH held AS (
       SELECT id FROM jobs
       WHERE id = $1 AND lease_token = $2 AND status = 'leased' AND ${leaseExpiry(expectExpired)}
       FOR UPDATE
     ), last AS (
       SELECT COALESCE(MAX(seq), 0) AS seq FROM run_events WHERE run_id = $3::uuid
     ), inserted AS (
       INSERT INTO run_events (run_id, seq, type, payload)
       SELECT $3::uuid, last.seq + listed.position::integer, listed.type, listed.payload::jsonb
       FROM held, last,
         unnest($4::text[], $5::text[]) WITH ORDINALITY AS listed(type, payload, position)
       ORDER BY listed.position
       RETURNING seq
     )
     SELECT (SELECT MAX(seq) FROM inserted)::integer AS seq, pg_notify('run_events', $6::text)
     FROM held`,
    [
      lease.jobId,
      lease.token,
      lease.runId,
      events.map((event) => event.type),
      events.map((event) => JSON.stringify(event)),
      lease.runId,
    ],
  );
  const appended = rows[0];
  if (!appended) throw new LeaseLostError(lease);
  return appended.seq;
}

function leaseExpiry(expectExpired: boolean): string {
  return expectExpired ? 'lease_expires_at <= now()' : 'lease_expires_at > now()';
}

export async function insertRunEvent(
  client: DbClient,
  runId: string,
  event: RunEvent,
): Promise<number> {
  return insertRunEvents(client, runId, [event]);
}

async function insertRunEvents(
  client: DbClient,
  runId: string,
  events: readonly RunEvent[],
): Promise<number> {
  const next = await client.query<{ seq: number }>(
    'SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM run_events WHERE run_id = $1',
    [runId],
  );
  const first = next.rows[0]!.seq;
  await client.query(
    `INSERT INTO run_events (run_id, seq, type, payload)
     SELECT $1, $2::integer + listed.position::integer - 1, listed.type, listed.payload::jsonb
     FROM unnest($3::text[], $4::text[]) WITH ORDINALITY AS listed(type, payload, position)
     ORDER BY listed.position`,
    [runId, first, events.map((event) => event.type), events.map((event) => JSON.stringify(event))],
  );
  return first + events.length - 1;
}

export async function holdsLease(client: DbClient, lease: Lease): Promise<boolean> {
  const { rowCount } = await client.query(
    `SELECT 1 FROM jobs
     WHERE id = $1 AND lease_token = $2 AND status = 'leased' AND ${leaseExpiry(false)}
     FOR UPDATE`,
    [lease.jobId, lease.token],
  );
  return rowCount === 1;
}

export async function assertLeaseHeld(client: DbClient, lease: Lease, expectExpired: boolean) {
  const { rowCount } = await client.query(
    `SELECT 1 FROM jobs
     WHERE id = $1 AND lease_token = $2 AND status = 'leased' AND ${leaseExpiry(expectExpired)}
     FOR UPDATE`,
    [lease.jobId, lease.token],
  );
  if (rowCount !== 1) throw new LeaseLostError(lease);
}

function finalReplyToStore(message: AssistantMessageRecord): string | null {
  const reply = message.finalReply ?? null;
  return reply === null || reply === message.content.trim() ? null : reply;
}

async function insertAssistantMessage(
  client: DbClient,
  runId: string,
  message: AssistantMessageRecord,
) {
  await client.query(
    `INSERT INTO messages (id, conversation_id, role, content, run_id, final_reply, agent_messages)
     SELECT $1, conversation_id, 'assistant', $2, id, $4, $5::jsonb FROM runs WHERE id = $3`,
    [
      message.id,
      message.content,
      runId,
      finalReplyToStore(message),
      message.agentMessages?.length ? JSON.stringify(message.agentMessages) : null,
    ],
  );
}

async function applyTransition(client: DbClient, lease: Lease, transition: RunTransition) {
  const isFinal = finalStatuses.has(transition.status);
  await client.query(
    `UPDATE runs SET
       status = $2,
       error = $3,
       started_at = COALESCE(started_at, now()),
       finished_at = CASE WHEN $4 THEN now() ELSE finished_at END
     WHERE id = $1`,
    [lease.runId, transition.status, transition.error ?? null, isFinal],
  );
  await client.query(
    'UPDATE conversations SET updated_at = now() WHERE id = (SELECT conversation_id FROM runs WHERE id = $1)',
    [lease.runId],
  );
  if (transition.status === 'succeeded') await applyAutoTitle(client, lease.runId);
  if (isFinal) {
    await client.query(
      `UPDATE jobs SET status = $2, lease_token = NULL, lease_expires_at = NULL, updated_at = now(),
         last_error = $3
       WHERE id = $1`,
      [lease.jobId, jobStatusFor(transition.status), transition.error ?? null],
    );
  }
}

export async function isCancelRequested(db: Db, runId: string): Promise<boolean> {
  const { rows } = await db.query<{ requested: boolean }>(
    'SELECT cancel_requested_at IS NOT NULL AS requested FROM runs WHERE id = $1',
    [runId],
  );
  return rows[0]?.requested ?? false;
}

export async function reasoningText(
  db: Queryable,
  runId: string,
  messageId: string,
): Promise<ReasoningText | null> {
  const { rows } = await db.query<{ text: string | null; started: boolean }>(
    `SELECT string_agg(payload->>'delta', '' ORDER BY seq)
         FILTER (WHERE type = 'REASONING_MESSAGE_CONTENT') AS text,
       bool_or(type = 'REASONING_START') AS started
     FROM run_events
     WHERE run_id = $1 AND payload->>'messageId' = $2
       AND type IN ('REASONING_START', 'REASONING_MESSAGE_CONTENT')`,
    [runId, messageId],
  );
  return rows[0]?.started ? { text: rows[0].text ?? '' } : null;
}
