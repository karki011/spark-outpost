import type { Approval, Run } from '@spark-outpost/contracts';

const KEPT_PLANNING = 'Kept planning';

export function keptPlanning(approval: Approval): boolean {
  if (approval.status !== 'denied' || approval.decidedBy !== 'user') return false;
  return Boolean(approval.payload.plan);
}

type TurnFacts = Pick<
  Run,
  'id' | 'parentRunId' | 'workflowLane' | 'prFollowUp' | 'queuedPlanChange'
>;

function chatTurn(run: TurnFacts): boolean {
  return !run.parentRunId && run.workflowLane !== true && run.prFollowUp !== true;
}

export function turnsRevisedByMessage(runs: readonly TurnFacts[]): ReadonlySet<string> {
  const turns = runs.filter(chatTurn);
  return new Set(
    turns.flatMap((turn, index) => (turns[index + 1]?.queuedPlanChange === true ? [turn.id] : [])),
  );
}

export function keptPlanningText(askedForChanges: boolean): string {
  return askedForChanges ? `${KEPT_PLANNING} · you asked for changes` : KEPT_PLANNING;
}
