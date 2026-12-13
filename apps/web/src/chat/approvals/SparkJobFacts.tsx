import './spark-action-card.css';
import {
  HANDOFF_READ_ONLY,
  HANDOFF_RESULT_STAYS,
  handoffRunsIn,
  type AskSparkAction,
} from '@spark-outpost/contracts';

export function SparkJobFacts({ action }: { action: AskSparkAction }) {
  const { handoff } = action;
  if (action.op !== 'hand_to_spark' || !handoff) return null;
  return (
    <dl className="sac-facts">
      <dt>Spark</dt>
      <dd>{handoff.sparkName}</dd>
      <dt>Request</dt>
      <dd>{action.text}</dd>
      <dt>Runs in</dt>
      <dd>{handoffRunsIn(handoff)}</dd>
      <dt>Result stays in</dt>
      <dd>{HANDOFF_RESULT_STAYS}</dd>
      <dt>Access</dt>
      <dd>{HANDOFF_READ_ONLY}</dd>
    </dl>
  );
}
