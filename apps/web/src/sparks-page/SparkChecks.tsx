import '../crew-flows/wf-state.css';
import './spark-live.css';
import { useId, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { WorkflowRun } from '@spark-outpost/contracts';
import { openWorkflowRun } from '../crew-flows/run-route.ts';
import { workflowRunKeys } from '../crew-flows/runs-api.ts';
import { scheduleSummary } from '../crew-flows/schedule-model.ts';
import { useWorkflowSchedules } from '../crew-flows/use-schedule.ts';
import { useWorkflowTriggersList } from '../crew-flows/use-triggers.ts';
import { useWorkflowRuns } from '../crew-flows/use-workflow-runs.ts';
import { workflowsApi } from '../crew-flows/workflows-api.ts';
import { hourCycle } from '../desktop/hour-cycle.ts';
import { teammateKeys } from '../teammates/teammates-api.ts';
import { CheckIcon, ClockIcon, MinusIcon, ResumeIcon, WarnIcon, XIcon } from '../ui/icons.tsx';
import {
  checkIsRunning,
  lastCheckResult,
  nextCheckLine,
  sparkChecks,
  type CheckResult,
  type CheckTone,
  type SparkCheck,
} from './spark-checks-model.ts';
import { useSparkUsage } from './use-spark-save.ts';

function ToneIcon({ tone }: { tone: CheckTone }) {
  if (tone === 'running') return <ResumeIcon />;
  if (tone === 'succeeded') return <CheckIcon className="wf-state-ic" />;
  if (tone === 'found') return <WarnIcon />;
  return tone === 'failed' ? <XIcon /> : <MinusIcon />;
}

function LastResult({ name, result }: { name: string; result: CheckResult | null }) {
  if (!result) return <span className="spk-chk-last spk-hint">Not run yet</span>;
  return (
    <button
      type="button"
      className="btn ghost sm spk-chk-last"
      aria-label={`Open the last run of ${name}: ${result.word}, ${result.when}`}
      onClick={() => openWorkflowRun(result.run.id)}
    >
      <span className="wf-state" data-state={result.tone}>
        <ToneIcon tone={result.tone} />
        {result.word}
      </span>
      <span className="spk-chk-when">{result.when}</span>
    </button>
  );
}

function useCheckNow(check: SparkCheck, runs: readonly WorkflowRun[] | undefined) {
  const client = useQueryClient();
  const sending = useRef(false);
  const [startedId, setStartedId] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: () =>
      workflowsApi.startRun(check.workflowId, {
        projectId: check.schedule.projectId,
        message: check.schedule.message,
      }),
    onSuccess: (run) => {
      setStartedId(run.id);
      return Promise.all([
        client.invalidateQueries({ queryKey: workflowRunKeys.list(check.workflowId) }),
        client.invalidateQueries({ queryKey: teammateKeys.all }),
      ]);
    },
    onSettled: () => {
      sending.current = false;
    },
  });
  const unseen = startedId !== null && !runs?.some((run) => run.id === startedId);
  const busy = runs === undefined || start.isPending || unseen || checkIsRunning(runs);
  const send = () => {
    if (sending.current || busy) return;
    sending.current = true;
    start.mutate();
  };
  return { busy, send, error: start.error };
}

function CheckRow({ check, now }: { check: SparkCheck; now: number }) {
  const runs = useWorkflowRuns(check.workflowId);
  const start = useCheckNow(check, runs.data);
  const cycle = hourCycle();
  const result = runs.data ? lastCheckResult(runs.data, check.quiet, now) : null;
  return (
    <li className="spk-chk">
      <div className="spk-row">
        <span className="spk-row-icon">
          <ClockIcon />
        </span>
        <span className="spk-row-text">
          <b>{check.name}</b>
          <small>
            {scheduleSummary(check.schedule, cycle)} ·{' '}
            {nextCheckLine(check.schedule, new Date(now), cycle)}
          </small>
        </span>
        {runs.data && <LastResult name={check.name} result={result} />}
        <button
          type="button"
          className="btn line sm"
          aria-label={`Check now: ${check.name}`}
          disabled={start.busy}
          onClick={start.send}
        >
          Check now
        </button>
      </div>
      {start.error && (
        <p className="spk-problem" role="alert">
          <WarnIcon /> Couldn’t start the check. {start.error.message}
        </p>
      )}
    </li>
  );
}

function useSparkChecks(sparkId: string): readonly SparkCheck[] {
  const usage = useSparkUsage(sparkId);
  const schedules = useWorkflowSchedules();
  const triggers = useWorkflowTriggersList();
  if (!usage.data || !schedules.data || triggers.isPending) return [];
  return sparkChecks(usage.data.workflows, schedules.data, triggers.data ?? null);
}

export function SparkChecks({
  sparkId,
  name,
  now,
}: {
  sparkId: string;
  name: string;
  now: number;
}) {
  const titleId = useId();
  const checks = useSparkChecks(sparkId);
  if (checks.length === 0) return null;
  return (
    <section className="spk-box" aria-labelledby={titleId}>
      <div className="spk-box-h">
        <h2 id={titleId}>Checks</h2>
        <span className="spk-box-meta">On a schedule</span>
      </div>
      <ul className="spk-rows" aria-label={`${name}’s scheduled checks`}>
        {checks.map((check) => (
          <CheckRow key={check.workflowId} check={check} now={now} />
        ))}
      </ul>
    </section>
  );
}
