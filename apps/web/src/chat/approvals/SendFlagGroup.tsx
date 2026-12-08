import { useId, useState } from 'react';
import type { RailFlag } from '@spark-outpost/contracts';
import { RowIcon } from '../rows/RowIcon.tsx';
import { flagNote } from './rail-flag-text.ts';
import {
  sendFlagRows,
  sendFlagState,
  sendFlagSummary,
  sharedRead,
  type SendFlagRow,
} from './send-flags.ts';
import { useDecideFlags } from './use-decide-flags.ts';

interface SendFlagGroupProps {
  flags: readonly RailFlag[];
  conversationId: string;
}

interface SendRowProps {
  row: SendFlagRow;
  showRead: boolean;
  busy: boolean;
  onDismiss: () => void;
}

function SendRow({ row, showRead, busy, onDismiss }: SendRowProps) {
  const { flag, parts } = row;
  const open = flag.status === 'open';
  return (
    <li className={open ? 'flag-group-row' : 'flag-group-row settled'}>
      <span className="flag-group-what">
        <span className="flag-group-to">{parts ? parts.target : flag.title}</span>
        {showRead && parts?.read && (
          <span className="flag-group-read"> after reading {parts.read}</span>
        )}
      </span>
      {open ? (
        <button
          type="button"
          className="btn ghost xs"
          disabled={busy}
          aria-label={`Got it: ${parts ? parts.target : flag.title}`}
          onClick={onDismiss}
        >
          Got it
        </button>
      ) : (
        <span className="flag-group-state">Dismissed</span>
      )}
    </li>
  );
}

export function SendFlagGroup({ flags, conversationId }: SendFlagGroupProps) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const decide = useDecideFlags(conversationId);
  const first = flags[0];
  if (!first) return null;
  const state = sendFlagState(flags);
  const openIds = flags.filter((flag) => flag.status === 'open').map((flag) => flag.id);
  const settled = openIds.length === 0;
  const rows = sendFlagRows(flags);
  const read = sharedRead(rows);
  const dismiss = (ids: readonly string[]) => decide.mutate({ ids, action: 'dismiss' });
  return (
    <>
      <div className={settled ? 'flag-line settled' : 'flag-line'}>
        <RowIcon name="flag" />
        <span className="flag-line-text">
          <b>Flag</b>: {sendFlagSummary(flags)}
          {state && <span className="flag-line-state"> · {state}</span>}
        </span>
        <button
          type="button"
          className="flag-line-details"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen(!open)}
        >
          Details
        </button>
      </div>
      <div id={listId} hidden={!open}>
        {open && (
          <section
            className={settled ? 'rail-flag flag-group settled' : 'rail-flag flag-group'}
            aria-label="Flagged by Spark"
          >
            <p className="rail-flag-sub">{flagNote(first)}</p>
            {read && <p className="flag-group-shared">Each was sent after reading {read}.</p>}
            <ul className="flag-group-list">
              {rows.map((row) => (
                <SendRow
                  key={row.flag.id}
                  row={row}
                  showRead={read === null}
                  busy={decide.isPending}
                  onDismiss={() => dismiss([row.flag.id])}
                />
              ))}
            </ul>
            {decide.isError && (
              <p className="rail-flag-err" role="alert">
                {decide.error.message}
              </p>
            )}
            {openIds.length > 1 && (
              <div className="rail-flag-actions">
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={decide.isPending}
                  onClick={() => dismiss(openIds)}
                >
                  Got it for all {openIds.length}
                </button>
              </div>
            )}
          </section>
        )}
      </div>
    </>
  );
}
