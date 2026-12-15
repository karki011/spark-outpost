import { THREADS_ICON } from '../app/rail-icons.tsx';

export function LookoutRow({ open, onOpen }: { open: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      className={open ? 'lookout-row on' : 'lookout-row'}
      aria-current={open ? 'page' : undefined}
      onClick={onOpen}
    >
      <span className="lookout-row-icon" aria-hidden="true">
        {THREADS_ICON}
      </span>
      <span className="lookout-row-name">Lookout</span>
      <span className="lookout-row-hint" aria-hidden="true">
        every camp
      </span>
    </button>
  );
}
