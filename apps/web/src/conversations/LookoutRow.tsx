import { StrokeIcon } from '../ui/icons.tsx';
import { StatusMark } from '../ui/status-marks.tsx';

export function LookoutRow({
  open,
  count,
  onOpen,
}: {
  open: boolean;
  count: number;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      className={open ? 'btn workspace-action lookout-row on' : 'btn workspace-action lookout-row'}
      aria-current={open ? 'page' : undefined}
      onClick={onOpen}
    >
      <StrokeIcon path="M2 19L9 6L14 14L17 9L23 19ZM6 12L9 13L11 10" />
      <span className="lookout-row-name">Lookout</span>
      {count > 0 && (
        <span
          className="workspace-attention"
          aria-label={count === 1 ? '1 chat needs your input' : count + ' chats need your input'}
          title={count === 1 ? '1 needs you' : count + ' need you'}
        >
          <StatusMark kind="needs" />
          <span className="workspace-count">{count}</span>
          {count === 1 ? 'needs you' : 'need you'}
        </span>
      )}
    </button>
  );
}
