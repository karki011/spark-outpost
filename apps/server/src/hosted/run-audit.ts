import { insertFinishedRunEntries } from '../persistence/audit-log.ts';
import type { Db } from '../persistence/db.ts';
import type { RunActor } from './run-access.ts';

export type HostedAction =
  | { action: 'hosted_start'; repository: string | null }
  | { action: 'hosted_message' }
  | { action: 'hosted_stop' }
  | { action: 'hosted_card'; approvalId: string; answer: 'allow' | 'deny' };

const UNIQUE_VIOLATION = '23505';
const ATTEMPTS = 3;

function who(actor: RunActor) {
  if (actor.kind === 'local') return { kind: 'local' };
  return { kind: 'hosted', userId: actor.user.id, email: actor.user.email, role: actor.user.role };
}

export async function auditHosted(
  db: Db,
  runId: string,
  actor: RunActor,
  action: HostedAction,
): Promise<void> {
  const payload = { ...action, by: who(actor) };
  const entry = {
    at: new Date(),
    direction: 'harness' as const,
    kind: 'notification' as const,
    method: 'spark/hosted_run',
    rpcId: null,
    sizeBytes: Buffer.byteLength(JSON.stringify(payload)),
    truncated: false,
    payload,
  };
  for (let attempt = 1; ; attempt++) {
    try {
      await insertFinishedRunEntries(db, runId, [entry]);
      return;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== UNIQUE_VIOLATION || attempt >= ATTEMPTS) {
        console.error('Could not audit a hosted run action:', action.action, code ?? 'unknown');
        return;
      }
    }
  }
}

export async function auditHostedOnce(
  db: Db,
  runId: string,
  actor: RunActor,
  action: Extract<HostedAction, { action: 'hosted_start' | 'hosted_message' }>,
): Promise<void> {
  const { rowCount } = await db.query(
    `SELECT 1 FROM run_protocol_log
     WHERE run_id = $1 AND method = 'spark/hosted_run' AND payload->>'action' = $2`,
    [runId, action.action],
  );
  if (rowCount === 0) await auditHosted(db, runId, actor, action);
}
