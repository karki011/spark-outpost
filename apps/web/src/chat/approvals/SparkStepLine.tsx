import './spark-step-line.css';
import { useId } from 'react';
import { sparkActionLabels, type Approval } from '@spark-outpost/contracts';
import { approvalAnchor } from '../../crew/conversation-crew.ts';
import { CheckIcon } from '../../ui/icons.tsx';
import { useActionReport } from '../status/status-context.ts';
import { McpSettingsButton, isMcpAction } from '../../settings/mcp/McpActionFacts.tsx';

export function ranWithoutCard(approval: Approval): boolean {
  const state = approval.payload.sparkResult?.state;
  return (
    approval.payload.sparkAction !== undefined &&
    approval.decidedBy === 'level' &&
    approval.status === 'allowed' &&
    (state === 'done' || state === 'running')
  );
}

export function whyNoCard(approval: Approval): string {
  return approval.payload.sparkAskedFor
    ? 'No card: your message asked for it.'
    : 'No card: the agent’s mode allows it.';
}

export function SparkStepLine({ approval }: { approval: Approval }) {
  const textId = useId();
  const action = approval.payload.sparkAction!;
  const result = approval.payload.sparkResult;
  const busy = result?.state !== 'done';
  const text = busy ? sparkActionLabels[action.action].doing : (result?.message ?? 'Done.');
  useActionReport(`action:${approval.id}`, busy ? sparkActionLabels[action.action].doing : null);
  return (
    <div
      className="appr spark-step-line"
      role="group"
      aria-labelledby={textId}
      id={approvalAnchor(approval.id)}
      title={whyNoCard(approval)}
    >
      {busy ? (
        <span className="ic appr-busy" aria-hidden="true" />
      ) : (
        <span className="ic" aria-hidden="true">
          <CheckIcon />
        </span>
      )}
      <p id={textId} role="status">
        {text}
      </p>
      {result?.url && (
        <a
          className="btn xs ghost"
          href={result.url}
          target="_blank"
          rel="noreferrer"
          aria-label={`Open: ${text}`}
        >
          Open
        </a>
      )}
      {isMcpAction(action) && <McpSettingsButton />}
    </div>
  );
}
