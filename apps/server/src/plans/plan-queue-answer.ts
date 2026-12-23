import {
  queuedPlanChange,
  type Approval,
  type RunMode,
  type RunStatus,
} from '@spark-outpost/contracts';
import {
  settlePending,
  toApproval,
  type AnsweringDevice,
  type ApprovalRow,
} from '../persistence/approvals.ts';
import { listQueue } from '../persistence/chat-queue.ts';
import { chatTurn } from '../persistence/chat-turns.ts';
import { withTransaction, type Db, type Queryable } from '../persistence/db.ts';
import { devicePlaceOf } from '../remote/card-place.ts';
import { rejectOption } from '../workflow/approval-options.ts';
import { planPhase } from './plan-phase.ts';

interface WaitingPlanRow extends ApprovalRow {
  workspace_id: string;
  turn_started_at: Date;
  ordinary_chat: boolean;
  has_project: boolean;
  run_status: RunStatus;
  provider: string | null;
  run_mode: RunMode | null;
  agent_mode: string | null;
  request: string | null;
}

function wasPlanning(plan: WaitingPlanRow): boolean {
  const phase = planPhase({
    ordinaryChat: plan.ordinary_chat,
    hasProject: plan.has_project,
    status: plan.run_status,
    provider: plan.provider,
    runMode: plan.run_mode,
    agentMode: plan.agent_mode,
    request: plan.request,
    pendingPlan: false,
  });
  return phase === 'planning';
}

async function conversationOf(db: Queryable, approvalId: string): Promise<string | null> {
  const { rows } = await db.query<{ conversation_id: string }>(
    `SELECT r.conversation_id FROM approvals a JOIN runs r ON r.id = a.run_id
     WHERE a.id = $1 AND a.status = 'pending' AND a.payload->>'plan' <> ''`,
    [approvalId],
  );
  return rows[0]?.conversation_id ?? null;
}

async function firstWaitingPlan(
  db: Queryable,
  conversationId: string,
  approvalId: string,
): Promise<WaitingPlanRow | null> {
  const { rows } = await db.query<WaitingPlanRow>(
    `SELECT a.*, c.workspace_id, r.created_at AS turn_started_at,
       c.kind = 'chat' AND c.session_type = 'chat' AND NOT EXISTS (
         SELECT 1 FROM profiles p WHERE p.assistant_conversation_id = c.id
       ) AS ordinary_chat,
       EXISTS (
         SELECT 1 FROM conversation_projects cp WHERE cp.conversation_id = c.id
       ) AS has_project,
       r.status AS run_status, r.provider, r.mode AS run_mode,
       COALESCE(r.used_mode, r.agent_mode) AS agent_mode,
       (SELECT um.content FROM messages um WHERE um.id = r.user_message_id) AS request
     FROM approvals a
     JOIN runs r ON r.id = a.run_id
     JOIN conversations c ON c.id = r.conversation_id
     WHERE a.id = $2 AND c.id = $1 AND a.status = 'pending' AND a.payload->>'plan' <> ''
       AND ${chatTurn('r')}
       AND NOT EXISTS (
         SELECT 1 FROM approvals earlier JOIN runs er ON er.id = earlier.run_id
         WHERE er.conversation_id = c.id AND earlier.status = 'pending'
           AND earlier.id <> a.id AND earlier.created_at <= a.created_at
       )
     FOR UPDATE OF a`,
    [conversationId, approvalId],
  );
  return rows[0] ?? null;
}

type Typist = { answers: false } | { answers: true; device: AnsweringDevice | null };

async function typistOf(db: Queryable, plan: WaitingPlanRow, messageId: string): Promise<Typist> {
  const sent = await db.query<{ device_id: string }>(
    'SELECT device_id FROM remote_messages WHERE message_id = $1',
    [messageId],
  );
  const deviceId = sent.rows[0]?.device_id;
  if (!deviceId) return { answers: true, device: null };
  const known = await db.query<AnsweringDevice>(
    `SELECT id, name FROM remote_devices
     WHERE id = $1 AND workspace_id = $2 AND revoked_at IS NULL`,
    [deviceId, plan.workspace_id],
  );
  const device = known.rows[0];
  if (!device) return { answers: false };
  const place = await devicePlaceOf(db, plan.workspace_id, device.id, plan.payload);
  return place.place === 'here' ? { answers: true, device } : { answers: false };
}

export async function answerPlanFromQueue(db: Db, approvalId: string): Promise<Approval | null> {
  const conversationId = await conversationOf(db, approvalId);
  if (!conversationId) return null;
  return withTransaction(db, async (client) => {
    await client.query('SELECT 1 FROM conversations WHERE id = $1 FOR UPDATE', [conversationId]);
    const plan = await firstWaitingPlan(client, conversationId, approvalId);
    if (!plan || !wasPlanning(plan)) return null;
    const next = (await listQueue(client, conversationId)).find((item) => !item.paused);
    if (!next || !queuedPlanChange(next, plan.turn_started_at.toISOString())) return null;
    const keepPlanning = rejectOption(toApproval(plan).options);
    if (!keepPlanning) return null;
    const typist = await typistOf(client, plan, next.id);
    if (!typist.answers) return null;
    return settlePending(client, approvalId, {
      status: 'denied',
      decidedBy: 'user',
      optionId: keepPlanning.optionId,
      scope: 'once',
      answeredDevice: typist.device,
    });
  });
}

export async function answerWaitingPlans(db: Db): Promise<number> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT a.id FROM approvals a JOIN runs r ON r.id = a.run_id
     WHERE a.status = 'pending' AND a.payload->>'plan' <> ''
       AND EXISTS (SELECT 1 FROM chat_queue q WHERE q.conversation_id = r.conversation_id)
     ORDER BY a.created_at`,
  );
  let answered = 0;
  for (const { id } of rows) {
    const settled = await answerPlanFromQueue(db, id).catch((error: unknown) => {
      console.error(`Could not answer plan ${id} from the queue`, error);
      return null;
    });
    if (settled) answered += 1;
  }
  return answered;
}
