import { CloseIcon } from '../tasks/TaskIcons.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { useFocusOnOpen } from './use-focus-on-open.ts';

interface PendingDetailProps {
  ticketKey: string;
  error: Error | null;
  backTo: string | null;
  focusOnOpen: boolean;
  onBack: () => void;
  onClose: () => void;
}

export function PendingDetail(props: PendingDetailProps) {
  const { ticketKey, error, backTo, onBack, onClose } = props;
  const heading = useFocusOnOpen<HTMLSpanElement>(props.focusOnOpen);
  return (
    <aside className="tk-detail" aria-label={`${ticketKey} details`} aria-busy={!error}>
      <div className="tk-detail-in">
        <div className="tk-dhead">
          {backTo && (
            <button
              type="button"
              className="btn line xs"
              aria-label={`Back to ${backTo}`}
              onClick={onBack}
            >
              ← {backTo}
            </button>
          )}
          <span className="tk-key" ref={heading} tabIndex={-1}>
            {ticketKey}
          </span>
          <button type="button" className="icon-btn" aria-label="Close details" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        {error ? (
          <p className="tk-quiet" role="alert">
            Couldn't open {ticketKey}. {error.message}
          </p>
        ) : (
          <Skeleton label={`Opening ${ticketKey}`} rows={4} />
        )}
      </div>
    </aside>
  );
}
