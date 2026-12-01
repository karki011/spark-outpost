import {
  SPARK_RUN_STATUS_WORDS,
  type SparkRunStatus,
  type SparkRunSummaryResponse,
} from '@spark-outpost/contracts';

const HEADLINE: readonly SparkRunStatus[] = ['needs_you', 'working', 'queued'];

interface RunCountsProps {
  summary: SparkRunSummaryResponse | undefined;
  active: SparkRunStatus | null;
  onPick: (status: SparkRunStatus) => void;
}

export function RunCounts({ summary, active, onPick }: RunCountsProps) {
  return (
    <div className="sr-counts" role="group" aria-label="Runs by status">
      {HEADLINE.map((status) => {
        const count = summary?.counts[status];
        return (
          <button
            key={status}
            type="button"
            className="sr-count-tile"
            data-status={status}
            aria-pressed={active === status}
            onClick={() => onPick(status)}
          >
            <span className="sr-count-num">{count ?? '–'}</span>
            <span className="sr-count-label">{SPARK_RUN_STATUS_WORDS[status]}</span>
          </button>
        );
      })}
    </div>
  );
}
