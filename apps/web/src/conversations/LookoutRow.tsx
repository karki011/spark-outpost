import { StrokeIcon } from '../ui/icons.tsx';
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
          className="workspace-count"
          aria-label={count === 1 ? '1 chat needs your input' : count + ' chats need your input'}
          title={count + ' need you'}
        >
          {count}
        </span>
      )}
    </button>
  );
}
