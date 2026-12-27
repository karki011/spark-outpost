import {
  modePosture,
  translateMode,
  providerName,
  type HandoffAction,
} from '@spark-outpost/contracts';
import { targetOf } from '../api/run-target.ts';
import { BadRequestError } from '../api/validation.ts';
import { resolveChatSettings, updateChatSettings } from '../persistence/chat-settings.ts';
import { chatTurn } from '../persistence/chat-turns.ts';
import { runMode, sendInTransaction } from '../persistence/conversations.ts';
import { withTransaction, type Db, type Queryable } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import { chatSparkPaused } from '../persistence/spark-pause.ts';
import { limitedPlanWindow } from './plan-limits.ts';

type Agent = 'claude' | 'codex';
interface Origin {
  conversation_id: string;
  provider: Agent;
  status: string;
  reason: 'near' | 'pace' | 'exhausted' | null;
  resume_at: Date | null;
  usage_handoff_from: Agent | null;
  steps: number;
  agent_mode: string | null;
  mode: string;
  level: string | null;
  continues_run_id: string | null;
}
async function origin(db: Queryable, workspace: string, id: string, lock = false) {
  if (lock)
    await db.query(
      'SELECT id FROM conversations WHERE workspace_id=$1 AND id=(SELECT conversation_id FROM runs WHERE id=$2) FOR UPDATE',
      [workspace, id],
    );
  const { rows } = await db.query<Origin>(
    `SELECT r.conversation_id,r.provider,r.status,r.agent_mode,r.mode,r.level,r.continues_run_id,
 c.usage_handoff_from,k.reason,k.resume_at,
 (SELECT count(*)::int FROM run_events e WHERE e.run_id=r.id AND e.seq<=k.through_seq AND e.type='STEP_FINISHED') AS steps
 FROM runs r JOIN conversations c ON c.id=r.conversation_id LEFT JOIN usage_checkpoints k ON k.run_id=r.id
 WHERE r.id=$1 AND c.workspace_id=$2 AND c.session_type='chat' AND c.archived_at IS NULL
 AND r.source='ui' AND r.provider IN ('claude','codex') AND r.cancel_requested_at IS NULL
 AND ${chatTurn('r')} AND r.role IS NULL AND r.remote_device_id IS NULL
 AND NOT EXISTS(SELECT 1 FROM profiles WHERE assistant_conversation_id=c.id)
`,
    [id, workspace],
  );
  return rows[0];
}
async function connected(db: Queryable, workspace: string, agent: Agent) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM provider_connections c
 LEFT JOIN provider_model_access a USING(workspace_id,provider)
 WHERE c.workspace_id=$1 AND c.provider=$2 AND c.method='cli' AND c.disconnected_at IS NULL
 AND c.last_test_ok IS DISTINCT FROM false AND a.account_kind='account'`,
    [workspace, agent],
  );
  return Boolean(rowCount);
}
async function available(db: Queryable, workspace: string, agent: Agent) {
  return (
    (await connected(db, workspace, agent)) &&
    !(await limitedPlanWindow(db, workspace, agent, new Date()))
  );
}
const other = (agent: Agent) => (agent === 'claude' ? 'codex' : 'claude');
export async function handoffState(db: Queryable, workspace: string, id: string) {
  const row = await origin(db, workspace, id);
  if (!row) return null;
  const backup = other(row.provider);
  const exhausted = row.reason === 'exhausted' && row.status === 'failed';
  const reset = exhausted ? await limitedPlanWindow(db, workspace, row.provider, new Date()) : null;
  return {
    reason: row.reason,
    steps: row.steps,
    automatic: row.usage_handoff_from,
    waiting: !!row.resume_at,
    reset: (row.resume_at ?? (reset ? new Date(reset.resetsAt) : null))?.toISOString() ?? null,
    backup: exhausted && (await available(db, workspace, backup)) ? backup : null,
  };
}
function refuse(): never {
  throw new BadRequestError(
    'This handoff is no longer available. Check the latest chat and provider settings.',
  );
}
type Action = HandoffAction | 'due' | 'auto';
export async function handoff(db: Db, workspace: string, id: string, action: Action) {
  return withTransaction(db, async (client) => {
    const row = await origin(client, workspace, id, true);
    if (!row) return refuse();
    const chat = row.conversation_id;
    if (action === 'disable') {
      await client.query('UPDATE conversations SET usage_handoff_from=NULL WHERE id=$1', [chat]);
      return;
    }
    if (action === 'cancel') {
      await client.query('UPDATE usage_checkpoints SET resume_at=NULL WHERE run_id=$1', [id]);
      return;
    }
    if (row.reason !== 'exhausted' || row.status !== 'failed') return refuse();
    const { rowCount } = await client.query(
      `SELECT 1 FROM runs r WHERE r.conversation_id=$1 AND
 (r.continues_run_id=$2 OR r.status IN ('queued','running','awaiting_approval') OR
 (${chatTurn('r')} AND (created_at,id)>(SELECT created_at,id FROM runs WHERE id=$2)))
 UNION ALL SELECT 1 FROM chat_queue WHERE conversation_id=$1 LIMIT 1`,
      [chat, id],
    );
    if (rowCount || (await chatSparkPaused(client, chat))) return refuse();
    const settings = await resolveChatSettings(client, chat);
    if (
      settings.provider !== row.provider ||
      settings.agentMode !== row.agent_mode ||
      (row.level && row.level !== settings.level)
    )
      return refuse();
    if (action === 'wait') {
      const window = await limitedPlanWindow(client, workspace, row.provider, new Date());
      if (!window) return refuse();
      await client.query('UPDATE usage_checkpoints SET resume_at=$2 WHERE run_id=$1', [
        id,
        window.resetsAt,
      ]);
      return;
    }
    if (row.resume_at && action !== 'due') return refuse();
    if (action === 'due' && (!row.resume_at || row.resume_at.getTime() > Date.now()))
      return refuse();
    if (
      action === 'auto' &&
      (row.usage_handoff_from !== row.provider || row.continues_run_id || row.resume_at)
    )
      return refuse();
    const to = action === 'due' ? row.provider : other(row.provider);
    if (!(await available(client, workspace, to))) return refuse();
    const posture = modePosture(row.provider, row.agent_mode);
    if (posture === 'unknown' || posture === 'denies') return refuse();
    const mode = translateMode(row.provider, row.agent_mode, to);
    const next =
      action === 'due'
        ? settings
        : await updateChatSettings(
            client,
            chat,
            { provider: to, agentMode: mode, level: settings.level },
            { checkModel: true },
          );
    const target = await targetOf(client, workspace, next);
    if (!target || target.provider !== to || modePosture(to, target.agentMode ?? null) !== posture)
      return refuse();
    if ((await runMode(client, chat, target.permission ?? null)) !== row.mode) return refuse();
    if (action === 'automatic')
      await client.query('UPDATE conversations SET usage_handoff_from=$2 WHERE id=$1', [
        chat,
        row.provider,
      ]);
    await client.query('UPDATE usage_checkpoints SET resume_at=NULL WHERE run_id=$1', [id]);
    const content =
      action === 'due'
        ? 'Resume after the usage reset.'
        : (action === 'auto' ? 'Automatic handoff to ' : 'Continue with ') +
          providerName(to) +
          ' from the saved checkpoint.';
    await sendInTransaction(
      client,
      chat,
      { id: newId(), content, source: 'ui', continuesRunId: id },
      target,
    );
  });
}
export async function resumeDue(db: Db) {
  const { rows } = await db.query<{
    run_id: string;
    workspace_id: string;
    resume_at: Date;
  }>(`SELECT k.run_id,c.workspace_id,k.resume_at FROM usage_checkpoints k
 JOIN runs r ON r.id=k.run_id JOIN conversations c ON c.id=r.conversation_id
 WHERE k.resume_at<=now() ORDER BY k.resume_at LIMIT 10`);
  for (const row of rows)
    await handoff(db, row.workspace_id, row.run_id, 'due').catch(async (error: unknown) => {
      if (!(error instanceof BadRequestError))
        console.error('Could not resume the saved handoff', error);
      await db.query(
        'UPDATE usage_checkpoints SET resume_at=NULL WHERE run_id=$1 AND resume_at=$2',
        [row.run_id, row.resume_at],
      );
    });
}
