import './thread-rows.css';
import type { ReactNode } from 'react';
import { THREAD_STATUS_WORDS, type ThreadStatus } from '@spark-outpost/contracts';
import { THREAD_MARKS } from './row-mark.ts';
import { BellIcon, CheckIcon, EyeIcon, PauseIcon, StrokeIcon } from '../ui/icons.tsx';

const ICONS: Record<ThreadStatus, ReactNode> = {
  needs_you: <BellIcon />,
  working: <StrokeIcon path="M12 3a9 9 0 1 0 9 9" />,
  held: <PauseIcon />,
  ready_for_review: <EyeIcon />,
  done: <CheckIcon className="sub-status-check" />,
};

export function ThreadStatusWord({
  status,
  markOnly = false,
}: {
  status: ThreadStatus;
  markOnly?: boolean;
}) {
  const word = THREAD_STATUS_WORDS[status];
  if (markOnly) {
    return (
      <span
        className="sub-status mark-only"
        data-status={status}
        data-mark={THREAD_MARKS[status]}
        title={word}
        role="img"
        aria-label={word}
      >
        {ICONS[status]}
      </span>
    );
  }
  return (
    <span className="sub-status" data-status={status}>
      {ICONS[status]}
      <span>{word}</span>
    </span>
  );
}
