import type { ReactNode } from 'react';
import type { ChatPullRequestState } from '@spark-outpost/contracts';
import {
  ClosedPullRequestIcon,
  DraftPullRequestIcon,
  MergedIcon,
  PullRequestIcon,
} from '../ui/icons.tsx';
import { useTooltip } from '../ui/Tooltip.tsx';

export const PULL_REQUEST_LABELS: Record<ChatPullRequestState, string> = {
  open: 'Pull request open',
  draft: 'Draft pull request',
  merged: 'Pull request merged',
  closed: 'Pull request closed',
};

const ICONS: Record<ChatPullRequestState, ReactNode> = {
  open: <PullRequestIcon />,
  draft: <DraftPullRequestIcon />,
  merged: <MergedIcon />,
  closed: <ClosedPullRequestIcon />,
};

export function PullRequestMark({ state }: { state: ChatPullRequestState }) {
  const label = PULL_REQUEST_LABELS[state];
  const tip = useTooltip(label);
  return (
    <>
      <span
        className={`row-pr ${state}`}
        role="img"
        aria-label={label}
        title=""
        data-pr={state}
        {...tip.triggerProps}
      >
        {ICONS[state]}
      </span>
      {tip.tooltip}
    </>
  );
}
