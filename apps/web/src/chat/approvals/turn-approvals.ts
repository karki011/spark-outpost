import {
  isTerminalRunStatus,
  type Approval,
  type ConversationDetail,
  type Run,
} from '@spark-outpost/contracts';
import { isCheckpoint } from '../checkpoints/checkpoint-model.ts';
import { shownApprovals } from '../crew/crew-items.ts';
import type { RunProjection } from '../run-projection.ts';

export function turnApprovals(
  run: Run,
  detail: ConversationDetail,
  stream: RunProjection,
  memberRunId: string | null,
): Approval[] {
  const stored = detail.approvals.filter(
    (approval) =>
      (approval.runId === run.id || approval.runId === memberRunId) && !isCheckpoint(approval),
  );
  if (isTerminalRunStatus(run.status)) return shownApprovals(stored);
  const pendingCheckpoint = detail.orchestrations?.[run.id]?.pendingCheckpoint;
  return shownApprovals(stored, pendingCheckpoint ? [pendingCheckpoint] : [], stream.approvals);
}
