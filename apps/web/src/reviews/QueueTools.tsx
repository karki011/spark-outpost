import { useMemo } from 'react';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { ArrowDownIcon, ArrowUpIcon } from '../ui/icons.tsx';
import { statusChoices } from './review-queue.ts';
import type { RowGroup } from './pull-rows.ts';

interface ToolsProps {
  groups: RowGroup[];
  filter: string;
  onFilter: (filter: string) => void;
  compact: boolean;
  onDensity: () => void;
}

export function QueueTools({ groups, filter, onFilter, compact, onDensity }: ToolsProps) {
  const choices = useMemo(() => statusChoices(groups), [groups]);
  const active = choices.find(
    ({ id, count }) => (id === 'running' || id === 'queued') && count > 0,
  );
  return (
    <div className="rv-tools">
      <ChoicePicker
        label="Filter by review status"
        value={filter}
        choices={choices}
        onChange={onFilter}
        showNote={false}
      />
      {active && active.id !== filter && (
        <button
          type="button"
          className="btn ghost xs rv-active-reviews"
          title={active.id === 'running' ? 'Show reviews in progress' : 'Show queued reviews'}
          onClick={() => onFilter(active.id)}
        >
          {active.count} {active.id === 'running' ? 'reviewing' : 'queued'}
        </button>
      )}
      <button
        type="button"
        className="btn ghost xs"
        title="Switch list density"
        onClick={onDensity}
      >
        {compact ? 'Compact' : 'Comfortable'}
      </button>
    </div>
  );
}

export function QueueNav({
  index,
  total,
  move,
}: {
  index: number;
  total: number;
  move: (step: number) => void;
}) {
  return (
    <div className="rv-nav">
      <span>
        {index + 1} of {total}
      </span>
      <button
        type="button"
        className="icon-btn"
        aria-label="Previous pull request"
        title="Previous pull request (K)"
        disabled={index === 0}
        onClick={() => move(-1)}
      >
        <ArrowUpIcon />
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label="Next pull request"
        title="Next pull request (J)"
        disabled={index === total - 1}
        onClick={() => move(1)}
      >
        <ArrowDownIcon />
      </button>
    </div>
  );
}
