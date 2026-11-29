import './spark-status.css';
import {
  REMOTE_REACH_LABELS,
  REMOTE_SPARK_STATUS_LABELS,
  type RemoteSpark,
} from '@spark-outpost/contracts';
import {
  CheckIcon,
  ClockIcon,
  KeyIcon,
  OfflineIcon,
  ShieldIcon,
  SpinnerIcon,
  WarnIcon,
} from '../ui/icons.tsx';
import { waitingWord } from './remote-sparks-copy.ts';

const STATUS_ICONS = {
  'not-paired': <ClockIcon />,
  'signing-in': <KeyIcon />,
  confirming: <ShieldIcon />,
  checking: <SpinnerIcon />,
  online: <CheckIcon />,
  offline: <OfflineIcon />,
} as const satisfies Record<RemoteSpark['status'], unknown>;

interface SparkStatusProps {
  spark: Pick<RemoteSpark, 'status' | 'needsYou'>;
  detail?: string | null;
}

export function SparkStatus({ spark, detail = null }: SparkStatusProps) {
  return (
    <>
      <span
        className={detail ? 'rs-status rs-status-detail' : 'rs-status'}
        data-status={spark.status}
        role={detail ? 'status' : undefined}
      >
        {STATUS_ICONS[spark.status]}
        {detail ?? REMOTE_SPARK_STATUS_LABELS[spark.status]}
      </span>
      {spark.needsYou > 0 && <span className="rs-needs">{waitingWord(spark.needsYou)}</span>}
    </>
  );
}

export function CustomDomainTag({ spark }: { spark: Pick<RemoteSpark, 'reach'> }) {
  if (spark.reach !== 'custom') return null;
  return (
    <span className="rs-tag">
      <WarnIcon />
      {REMOTE_REACH_LABELS.custom}
    </span>
  );
}
