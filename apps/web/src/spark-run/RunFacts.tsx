import { providerLabel, type SparkRun } from '@spark-outpost/contracts';
import { BranchIcon } from '../ui/icons.tsx';
import { formatElapsed } from '../ui/elapsed.ts';
import { LiveElapsed } from '../ui/LiveElapsed.tsx';
import { relativeTime } from '../ui/relative-time.ts';
import { formatCost, fullTime } from './spark-run-model.ts';

function Working({ run }: { run: SparkRun }) {
  const live = run.status === 'working' && run.startedAt !== null && run.finishedAt === null;
  if (live && run.startedAt) {
    return (
      <span className="sr-fact">
        <span className="sr-label">Working for </span>
        <LiveElapsed since={Date.parse(run.startedAt)} />
      </span>
    );
  }
  const { workingMs } = run.measures;
  if (workingMs === null) return null;
  return (
    <span className="sr-fact">
      <span className="sr-label">Worked </span>
      {formatElapsed(workingMs)}
    </span>
  );
}

export function RunFacts({ run, now }: { run: SparkRun; now: number }) {
  const cost = formatCost(run.measures.costUsd, run.measures.costSource);
  const agent = [providerLabel(run.provider), run.model].filter(Boolean).join(' · ');
  return (
    <span className="sr-facts">
      {run.branch && (
        <span className="sr-fact">
          <BranchIcon />
          <code>{run.branch}</code>
        </span>
      )}
      {run.pullRequest && (
        <span className="sr-fact">
          PR #{run.pullRequest.number} {run.pullRequest.state}
        </span>
      )}
      <span className="sr-fact">{agent}</span>
      <Working run={run} />
      {cost && (
        <span className="sr-fact">
          <span className="sr-label">Cost </span>
          {cost}
        </span>
      )}
      <time className="sr-fact" dateTime={run.createdAt} title={fullTime(run.createdAt)}>
        {relativeTime(run.createdAt, now)}
      </time>
    </span>
  );
}
