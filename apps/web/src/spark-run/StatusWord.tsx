import type { ReactNode } from 'react';
import {
  SPARK_RUN_STATUS_WORDS,
  threadStatusSchema,
  type SparkRunStatus,
} from '@spark-outpost/contracts';
import { ThreadStatusWord } from '../conversations/ThreadStatusWord.tsx';
import { ClockIcon, StrokeIcon, WarnIcon } from '../ui/icons.tsx';

const EXTRA_ICONS: Partial<Record<SparkRunStatus, ReactNode>> = {
  queued: <ClockIcon />,
  failed: <WarnIcon />,
  stopped: <StrokeIcon path="M7 7h10v10H7z" />,
};

export function StatusWord({ status }: { status: SparkRunStatus }) {
  const shared = threadStatusSchema.safeParse(status);
  if (shared.success) return <ThreadStatusWord status={shared.data} />;
  return (
    <span className="sub-status" data-status={status}>
      {EXTRA_ICONS[status]}
      <span>{SPARK_RUN_STATUS_WORDS[status]}</span>
    </span>
  );
}
