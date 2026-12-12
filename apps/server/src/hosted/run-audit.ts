import { insertFinishedRunEntries, insertFinishedRunEntriesIn } from '../persistence/audit-log.ts';
import { withTransaction, type Db, type DbClient } from '../persistence/db.ts';
import type { RunActor } from './run-access.ts';

export type HostedAction =
  | { action: 'hosted_start'; repository: string | null }
  | { action: 'hosted_message' }
  | { action: 'hosted_stop' }
  | { action: 'hosted_card'; approvalId: string; answer: 'allow' | 'deny' }
  | { action: 'hosted_publish_choice'; publish: 'pull_request' | 'keep' }
  | {
      action: 'hosted_publish';
      outcome: 'published' | 'pushed' | 'not_published';
      branch: string | null;
      commit: string | null;
      pullRequest: number | null;
    };

const UNIQUE_VIOLATION = '23505';
const ATTEMPTS = 3;

function who(actor: RunActor) {
  if (actor.kind === 'local') return { kind: 'local' };
  if (actor.kind === 'agent') {
    return { kind: 'agent', userId: actor.user.id, tokenId: actor.grant.tokenId };
  }
  return { kind: 'hosted', userId: actor.user.id, email: actor.user.email, role: actor.user.role };
}

function entryOf(actor: RunActor, action: HostedAction) {
  const payload = { ...action, by: who(actor) };
  return {
    at: new Date(),
    direction: 'harness' as const,
    kind: 'notification' as const,
    method: 'spark/hosted_run',
    rpcId: null,
    sizeBytes: Buffer.byteLength(JSON.stringify(payload)),
    truncated: false,
    payload,
  };
}

async function audited(action: HostedAction['action'], write: () => Promise<void>): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await write();
      return;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== UNIQUE_VIOLATION || attempt >= ATTEMPTS) {
        console.error('Could not audit a hosted run action:', action, code ?? 'unknown');
        return;
      }
    }
  }
}

export async function auditHosted(
  db: Db,
  runId: string,
  actor: RunActor,
  action: HostedAction,
): Promise<void> {
  const entry = entryOf(actor, action);
  await audited(action.action, () => insertFinishedRunEntries(db, runId, [entry]));
}

async function writeOnce(
  client: DbClient,
  runId: string,
  entry: ReturnType<typeof entryOf>,
): Promise<void> {
  await client.query('SELECT id FROM runs WHERE id = $1 FOR UPDATE', [runId]);
  const { rowCount } = await client.query(
    `SELECT 1 FROM run_protocol_log
     WHERE run_id = $1 AND method = 'spark/hosted_run' AND payload->>'action' = $2`,
    [runId, entry.payload.action],
  );
  if (rowCount === 0) await insertFinishedRunEntriesIn(client, runId, [entry]);
}

export async function auditHostedOnce(
  db: Db,
  runId: string,
  actor: RunActor,
  action: Extract<HostedAction, { action: 'hosted_start' | 'hosted_message' }>,
): Promise<void> {
  const entry = entryOf(actor, action);
  await audited(action.action, () =>
    withTransaction(db, (client) => writeOnce(client, runId, entry)),
  );
}
