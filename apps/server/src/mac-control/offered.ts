import type { Queryable } from '../persistence/db.ts';
import { runFromDevice } from '../remote/run-mark.ts';

export async function workspaceMacControl(db: Queryable, workspaceId: string) {
  const { rows } = await db.query<{ mac_control: boolean }>(
    'SELECT mac_control FROM profiles WHERE workspace_id = $1',
    [workspaceId],
  );
  return rows[0]?.mac_control === true;
}

export interface MacScope {
  conversationId: string | null;
  runId: string | null;
  readOnly?: boolean;
  assistant?: boolean;
  pilot?: boolean;
}

async function switchedOn(db: Queryable, conversationId: string): Promise<boolean> {
  const { rows } = await db.query<{ on: boolean }>(
    `SELECT p.mac_control AS on FROM conversations c
      JOIN profiles p ON p.workspace_id = c.workspace_id WHERE c.id = $1`,
    [conversationId],
  );
  return rows[0]?.on === true;
}

export async function childRun(db: Queryable, runId: string): Promise<boolean> {
  const { rows } = await db.query<{ child: boolean }>(
    'SELECT parent_run_id IS NOT NULL AS child FROM runs WHERE id = $1',
    [runId],
  );
  return rows[0]?.child === true;
}

export type MacRefusedRun = 'off' | 'remote' | 'child' | 'voice' | 'read_only' | 'no_chat';

export async function spokenRun(db: Queryable, runId: string): Promise<boolean> {
  const { rows } = await db.query<{ spoken: boolean }>(
    `SELECT COALESCE((SELECT p.source FROM runs p WHERE p.id = r.parent_run_id), r.source)
       = 'voice' AS spoken FROM runs r WHERE r.id = $1`,
    [runId],
  );
  return rows[0]?.spoken === true;
}

export async function macRunRefusal(db: Queryable, scope: MacScope): Promise<MacRefusedRun | null> {
  if (scope.readOnly && !scope.assistant) return 'read_only';
  if (!scope.conversationId) return 'no_chat';
  if (scope.pilot) {
    if (!scope.runId || !scope.assistant || !scope.readOnly) return 'voice';
    const live = await db.query(
      `SELECT 1 FROM runs r JOIN profiles p ON p.assistant_conversation_id = r.conversation_id
        JOIN jobs j ON j.run_id = r.id
       WHERE r.id = $1 AND r.conversation_id = $2 AND r.voice_pilot AND r.source = 'voice'
         AND r.parent_run_id IS NULL AND r.remote_device_id IS NULL AND p.mac_control
         AND r.status IN ('running','awaiting_approval') AND r.cancel_requested_at IS NULL
         AND r.created_at > now() - interval '10 minutes'
         AND j.status = 'leased' AND j.attempts = 1 AND j.lease_expires_at > now()
         AND NOT EXISTS (
           SELECT 1 FROM approvals a WHERE a.run_id = r.id
             AND (a.status IN ('denied', 'expired') OR a.answered_device_id IS NOT NULL
               OR (a.status = 'allowed' AND a.decided_by IS DISTINCT FROM 'user'))
         )`,
      [scope.runId, scope.conversationId],
    );
    return live.rowCount === 1 ? null : 'voice';
  }
  const runRefusal = scope.runId ? await refusedRun(db, scope.runId) : null;
  if (runRefusal) return runRefusal;
  if (!(await switchedOn(db, scope.conversationId))) return 'off';
  return null;
}

async function refusedRun(db: Queryable, runId: string): Promise<MacRefusedRun | null> {
  if (await runFromDevice(db, runId)) return 'remote';
  if (await childRun(db, runId)) return 'child';
  if (await spokenRun(db, runId)) return 'voice';
  return null;
}
