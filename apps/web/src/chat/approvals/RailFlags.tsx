import './rail-flags.css';
import { useId, useState } from 'react';
import type { ConversationDetail, RailFlag, RailOriginal } from '@spark-outpost/contracts';
import { ShieldIcon } from '../../ui/icons.tsx';
import { copyButtonText, useCopyFeedback } from '../../ui/use-copy-feedback.ts';
import { RowIcon } from '../rows/RowIcon.tsx';
import { flagNote } from './rail-flag-text.ts';
import { SendFlagGroup } from './SendFlagGroup.tsx';
import { useDecideFlags } from './use-decide-flags.ts';

function Original({ original }: { original: RailOriginal }) {
  const { state, copy } = useCopyFeedback();
  return (
    <details className="rail-original">
      <summary>Original of {original.path}</summary>
      <pre>{original.text}</pre>
      <button type="button" className="btn line sm" onClick={() => copy(original.text)}>
        {copyButtonText(state)}
      </button>
    </details>
  );
}

function settledLine(flag: RailFlag): string {
  return flag.status === 'reverted' ? 'Reverted to before this run.' : 'Dismissed.';
}

export function RailFlagCard({ flag, conversationId }: { flag: RailFlag; conversationId: string }) {
  const decide = useDecideFlags(conversationId);
  const answer = (action: 'dismiss' | 'revert') => decide.mutate({ ids: [flag.id], action });
  const open = flag.status === 'open';
  return (
    <section className={open ? 'rail-flag' : 'rail-flag settled'} aria-label="Flagged by Spark">
      <p className="rail-flag-h">
        <ShieldIcon />
        <b>{flag.title}</b>
      </p>
      {open ? (
        <>
          <p className="rail-flag-sub">{flagNote(flag)}</p>
          {flag.originals.map((original) => (
            <Original key={original.path} original={original} />
          ))}
          {decide.isError && (
            <p className="rail-flag-err" role="alert">
              {decide.error.message}
            </p>
          )}
          <div className="rail-flag-actions">
            {flag.inside && (
              <button
                type="button"
                className="btn line sm"
                disabled={decide.isPending}
                onClick={() => answer('revert')}
              >
                Revert
              </button>
            )}
            <button
              type="button"
              className="btn ghost sm"
              disabled={decide.isPending}
              onClick={() => answer('dismiss')}
            >
              Got it
            </button>
          </div>
        </>
      ) : (
        <p className="rail-flag-sub" role="status">
          {settledLine(flag)}
        </p>
      )}
    </section>
  );
}

function FlagLine({ flag, conversationId }: { flag: RailFlag; conversationId: string }) {
  const [open, setOpen] = useState(false);
  const cardId = useId();
  const settled = flag.status !== 'open';
  return (
    <>
      <div className={settled ? 'flag-line settled' : 'flag-line'}>
        <RowIcon name="flag" />
        <span className="flag-line-text">
          <b>Flag</b>: {flag.title}
          {settled && <span className="flag-line-state"> · {settledLine(flag)}</span>}
        </span>
        <button
          type="button"
          className="flag-line-details"
          aria-expanded={open}
          aria-controls={cardId}
          onClick={() => setOpen(!open)}
        >
          Details
        </button>
      </div>
      <div id={cardId} hidden={!open}>
        {open && <RailFlagCard flag={flag} conversationId={conversationId} />}
      </div>
    </>
  );
}

export function FlagGroupLine({
  flags,
  conversationId,
}: {
  flags: readonly RailFlag[];
  conversationId: string;
}) {
  const only = flags.length === 1 ? flags[0] : undefined;
  return only ? (
    <FlagLine flag={only} conversationId={conversationId} />
  ) : (
    <SendFlagGroup flags={flags} conversationId={conversationId} />
  );
}

export function OpenRailFlags({ detail }: { detail: ConversationDetail }) {
  const flags = (detail.railFlags ?? []).filter((flag) => flag.status === 'open');
  if (flags.length === 0) return null;
  return (
    <div className="native-approvals" role="group" aria-label="Flagged by Spark">
      {flags.map((flag) => (
        <RailFlagCard key={flag.id} flag={flag} conversationId={detail.conversation.id} />
      ))}
    </div>
  );
}
