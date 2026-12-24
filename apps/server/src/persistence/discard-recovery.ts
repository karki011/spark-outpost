import { isTerminalRunStatus, runStatusSchema } from '@spark-outpost/contracts';
import { restoreDiscard } from '../projects/discard-recovery.ts';
import {
  ApprovalNotFoundError,
  ApprovalConflictError,
  type ApprovalRow,
  toApproval,
} from './approvals.ts';
import { withTransaction, type Db } from './db.ts';

export async function restoreSavedWork(db: Db, workspaceId: string, id: string) {
  return withTransaction(db, async (client) => {
    const { rows } = await client.query<ApprovalRow & { run_status: string }>(
      `SELECT a.*,r.status as run_status FROM approvals a
       JOIN runs r ON r.id = a.run_id
       JOIN conversations c ON c.id = r.conversation_id
       WHERE a.id = $1 AND c.workspace_id = $2 AND a.payload ? 'recovery' AND a.decided_by='level'
       FOR UPDATE OF a`,
      [id, workspaceId],
    );
    const row = rows[0];
    const saved = row?.payload.recovery;
    if (!row || !saved) throw new ApprovalNotFoundError();
    if (saved.restored) return toApproval(row);
    if (!isTerminalRunStatus(runStatusSchema.parse(row.run_status)))
      throw new ApprovalConflictError('Wait for this turn to finish before restoring.');
    await restoreDiscard(saved);
    const updated = await client.query<ApprovalRow>(
      `UPDATE approvals SET payload=jsonb_set(payload,'{recovery,restored}','true') WHERE id=$1 RETURNING *`,
      [id],
    );
    return toApproval(updated.rows[0]!);
  });
}
