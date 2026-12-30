import '../crew-flows/wf-state.css';
import './spark-live.css';
import { useEffect, useId } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorkflowRun } from '@spark-outpost/contracts';
import { openWorkflowRun } from '../crew-flows/run-route.ts';
import { workflowRunKeys } from '../crew-flows/runs-api.ts';
import { scheduleSummary } from '../crew-flows/schedule-model.ts';
import { useWorkflowSchedules } from '../crew-flows/use-schedule.ts';
import { useWorkflowTriggersList } from '../crew-flows/use-triggers.ts';
import { useWorkflowRuns } from '../crew-flows/use-workflow-runs.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createWorkflowsApi } from '../crew-flows/workflows-api.ts';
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

export function LastResult({ name, result }: { name: string; result: CheckResult | null }) {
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

const checkNowKey = (workflowId: string) => ['check-now', workflowId] as const;

const checkNowErrorKey = (workflowId: string) => ['check-now-error', workflowId] as const;

const SENDING = 'sending';

type CheckNowMark = string | null;

export function useCheckNow(check: SparkCheck, runs: readonly WorkflowRun[] | undefined) {
  const client = useQueryClient();
  const workflowsApi = usePlaceApi(createWorkflowsApi);
  const key = checkNowKey(check.workflowId);
  const mark =
    useQuery<CheckNowMark>({ queryKey: key, queryFn: () => null, enabled: false }).data ?? null;
  const errorKey = checkNowErrorKey(check.workflowId);
  const error =
    useQuery<Error | null>({ queryKey: errorKey, queryFn: () => null, enabled: false }).data ??
    null;
  const start = useMutation({
    mutationFn: () =>
      workflowsApi.startRun(check.workflowId, {
        projectId: check.schedule.projectId,
        message: check.schedule.message,
      }),
    onSuccess: (run) => {
      client.setQueryData<CheckNowMark>(key, run.id);
      return Promise.all([
        client.invalidateQueries({ queryKey: workflowRunKeys.list(check.workflowId) }),
        client.invalidateQueries({ queryKey: teammateKeys.all }),
      ]);
    },
    onError: (failure) => {
      client.setQueryData<Error | null>(errorKey, failure);
      client.setQueryData<CheckNowMark>(key, null);
    },
  });
  const startedId = mark === SENDING ? null : mark;
  const shown = startedId !== null && runs?.some((run) => run.id === startedId) === true;
  useEffect(() => {
    if (shown) client.setQueryData<CheckNowMark>(key, null);
  });
  const waiting = mark !== null && !shown;
  const busy = runs === undefined || waiting || checkIsRunning(runs);
  const send = () => {
    if (busy || client.getQueryData<CheckNowMark>(key)) return;
    client.setQueryData<CheckNowMark>(key, SENDING);
    client.setQueryData<Error | null>(errorKey, null);
    start.mutate();
  };
  return { busy, send, error };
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
        {!runs.data && runs.isError && (
          <span className="spk-chk-last spk-chk-lost">
            <WarnIcon /> Couldn’t load the last result.
            <button
              type="button"
              className="btn ghost sm"
              aria-label={`Try loading the last result of ${check.name} again`}
              onClick={() => void runs.refetch()}
            >
              Try again
            </button>
          </span>
        )}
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

interface LoadedChecks {
  checks: readonly SparkCheck[];
  problem: string | null;
  retry: () => void;
}

export function useSparkChecks(sparkId: string): LoadedChecks {
  const usage = useSparkUsage(sparkId);
  const schedules = useWorkflowSchedules();
  const triggers = useWorkflowTriggersList();
  const retry = () => {
    if (usage.isError) void usage.refetch();
    if (schedules.isError) void schedules.refetch();
  };
  if (!usage.data) {
    return { checks: [], problem: usage.error?.message ?? null, retry };
  }
  const used = usage.data.workflows;
  if (used.length === 0) return { checks: [], problem: null, retry };
  if (!schedules.data) {
    return { checks: [], problem: schedules.error?.message ?? null, retry };
  }
  if (triggers.isPending) return { checks: [], problem: null, retry };
  const checks = sparkChecks(used, schedules.data, triggers.data ?? null);
  return { checks, problem: null, retry };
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
  const { checks, problem, retry } = useSparkChecks(sparkId);
  if (problem !== null) {
    return (
      <section className="spk-box" aria-labelledby={titleId}>
        <div className="spk-box-h">
          <h2 id={titleId}>Checks</h2>
        </div>
        <p className="spk-problem" role="alert">
          <WarnIcon /> Couldn’t load this Spark’s checks. {problem}
        </p>
        <button
          type="button"
          className="btn ghost sm"
          aria-label="Try loading the checks again"
          onClick={retry}
        >
          Try again
        </button>
      </section>
    );
  }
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
