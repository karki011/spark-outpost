import './reply-line.css';
import {
  REOPEN_LABEL,
  SETTLE_LABEL,
  settleHint,
  settleStopsTurn,
  shownChatTitle,
  type ThreadRow,
} from '@spark-outpost/contracts';
import { useReopenThread, useSettleThread } from '../../tasks/use-threads.ts';

interface SettleButtonProps {
  row: Pick<ThreadRow, 'id' | 'title' | 'status' | 'pullRequest' | 'settled'>;
  className: string;
  onPress?: () => void;
}

export function SettleButton({ row, className, onPress }: SettleButtonProps) {
  const settle = useSettleThread();
  const reopen = useReopenThread();
  const change = row.settled ? reopen : settle;
  const label = row.settled ? REOPEN_LABEL : SETTLE_LABEL;
  const error = settle.error ?? reopen.error;
  if (!row.settled && !settle.isPending && settleStopsTurn(row.status)) return null;
  const press = () => {
    if (change.isPending) return;
    settle.reset();
    reopen.reset();
    onPress?.();
    change.mutate(row.id);
  };
  return (
    <>
      <button
        type="button"
        className={className}
        aria-label={`${label}: ${shownChatTitle(row.title)}`}
        aria-disabled={change.isPending || undefined}
        title={row.settled ? undefined : settleHint(row.status, row.pullRequest)}
        onClick={press}
      >
        {label}
      </button>
      {error && (
        <p className="trl-error" role="alert">
          {error.message}
        </p>
      )}
    </>
  );
}
