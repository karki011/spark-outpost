import './spark-step-line.css';
import './settled-line.css';
import { useId } from 'react';
import { settledByAgentLine, shownChatTitle, type Approval } from '@spark-outpost/contracts';
import { approvalAnchor } from '../../crew/conversation-crew.ts';
import { useReopenThread, useThreads } from '../../tasks/use-threads.ts';
import { CheckIcon } from '../../ui/icons.tsx';

export function settledThread(approval: Approval): boolean {
  return (
    approval.payload.sparkAction?.action === 'settle_thread' &&
    approval.payload.sparkResult?.state === 'done'
  );
}

export function SettledLine({ approval }: { approval: Approval }) {
  const textId = useId();
  const action = approval.payload.sparkAction;
  const settle = action?.action === 'settle_thread' ? action : null;
  const rows = useThreads(settle?.parent.id);
  const reopen = useReopenThread();
  if (!settle) return null;
  const title = shownChatTitle(settle.thread.title);
  const stands = rows.data?.some(
    (row) => row.id === settle.thread.id && row.settled?.approvalId === approval.id,
  );
  return (
    <div
      className="appr spark-step-line settled-line"
      role="group"
      aria-labelledby={textId}
      id={approvalAnchor(approval.id)}
    >
      <span className="ic" aria-hidden="true">
        <CheckIcon />
      </span>
      <p id={textId}>{settledByAgentLine(title, settle.reason)}</p>
      {stands && (
        <button
          type="button"
          className="btn xs ghost"
          aria-label={`Undo: reopen ${title}`}
          aria-disabled={reopen.isPending || undefined}
          onClick={() => {
            if (!reopen.isPending) reopen.mutate(settle.thread.id);
          }}
        >
          Undo
        </button>
      )}
      {reopen.error && (
        <span className="settled-line-error" role="alert">
          {reopen.error.message}
        </span>
      )}
    </div>
  );
}
