import type { ReactNode } from 'react';
import {
  SPARK_RUN_STATUS_WORDS,
  subChatStatusSchema,
  type SparkRunStatus,
} from '@spark-outpost/contracts';
import { SubChatStatusWord } from '../conversations/SubChatStatusWord.tsx';
import { ClockIcon, StrokeIcon, WarnIcon } from '../ui/icons.tsx';

const EXTRA_ICONS: Partial<Record<SparkRunStatus, ReactNode>> = {
  queued: <ClockIcon />,
  failed: <WarnIcon />,
  stopped: <StrokeIcon path="M7 7h10v10H7z" />,
};

export function StatusWord({ status }: { status: SparkRunStatus }) {
  const shared = subChatStatusSchema.safeParse(status);
  if (shared.success) return <SubChatStatusWord status={shared.data} />;
  return (
    <span className="sub-status" data-status={status}>
      {EXTRA_ICONS[status]}
      <span>{SPARK_RUN_STATUS_WORDS[status]}</span>
    </span>
  );
}
