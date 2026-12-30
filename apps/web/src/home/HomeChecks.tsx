import { useQuery } from '@tanstack/react-query';
import type { TeammateView } from '@spark-outpost/contracts';
import { scheduleSummary } from '../crew-flows/schedule-model.ts';
import { useWorkflowSchedules } from '../crew-flows/use-schedule.ts';
import { useWorkflowTriggersList } from '../crew-flows/use-triggers.ts';
import { useWorkflowRuns } from '../crew-flows/use-workflow-runs.ts';
import { createWorkflowsApi, workflowKeys } from '../crew-flows/workflows-api.ts';
import { hourCycle } from '../desktop/hour-cycle.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { LastResult } from '../sparks-page/SparkChecks.tsx';
import { lastCheckResult, nextCheckLine, sparkChecks } from '../sparks-page/spark-checks-model.ts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import { HomeCard, HomeRow, HomeRows } from './HomeCards.tsx';
import { homeChecks, type HomeCheck } from './checks-model.ts';

interface HomeChecksProps {
  sparks: readonly TeammateView[];
  now: number;
  onOpenSpark: (sparkId: string) => void;
}

function useHomeChecks(sparks: readonly TeammateView[]): HomeCheck<TeammateView>[] {
  const enabled = sparks.length > 0;
  const workflowsApi = usePlaceApi(createWorkflowsApi);
  const workflows = useQuery({
    queryKey: workflowKeys.all,
    queryFn: workflowsApi.list,
    enabled,
  });
  const schedules = useWorkflowSchedules();
  const triggers = useWorkflowTriggersList();
  if (!workflows.data || !schedules.data) return [];
  const checks = sparkChecks(workflows.data, schedules.data, triggers.data ?? []);
  return homeChecks(checks, workflows.data, sparks);
}

function CheckRow(props: {
  entry: HomeCheck<TeammateView>;
  index: number;
  now: number;
  onOpen: () => void;
}) {
  const { spark, check } = props.entry;
  const runs = useWorkflowRuns(check.workflowId);
  const cycle = hourCycle();
  const result = runs.data ? lastCheckResult(runs.data, check.quiet, props.now) : null;
  return (
    <HomeRow
      index={props.index}
      label={
        <span className="hrow-face">
          <TeammateFace face={spark.face} size={24} />
        </span>
      }
      title={`${spark.name} · ${check.name}`}
      line={`${scheduleSummary(check.schedule, cycle)} · ${nextCheckLine(check.schedule, new Date(props.now), cycle)}`}
      onTitle={{ name: `Open ${spark.name}’s page`, open: props.onOpen }}
      trailing={runs.data && <LastResult name={check.name} result={result} />}
    />
  );
}

export function HomeChecks({ sparks, now, onOpenSpark }: HomeChecksProps) {
  const checks = useHomeChecks(sparks);
  if (checks.length === 0) return null;
  return (
    <HomeCard id="home-checks" title="Checks" count={checks.length}>
      <HomeRows label="Checks">
        {checks.map((entry, index) => (
          <CheckRow
            key={entry.check.workflowId}
            entry={entry}
            index={index}
            now={now}
            onOpen={() => onOpenSpark(entry.spark.id)}
          />
        ))}
      </HomeRows>
    </HomeCard>
  );
}
