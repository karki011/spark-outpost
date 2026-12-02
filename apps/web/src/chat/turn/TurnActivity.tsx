import type { BackgroundTask, BackgroundWait, Run, SubagentRow } from '@spark-outpost/contracts';
import { modelOf } from '../../crew/chat-agent.ts';
import { BackgroundWork } from '../BackgroundWork.tsx';
import { BackgroundStrip } from '../background/BackgroundStrip.tsx';
import { SubagentsLine } from '../subagents/SubagentsLine.tsx';
import { WorkingLine } from './TurnParts.tsx';
import type { LeadStep } from './live-label.ts';

interface TurnActivityProps {
  run: Run;
  subagents: readonly SubagentRow[];
  tasks?: readonly BackgroundTask[];
  working: boolean;
  waiting: boolean;
  background: BackgroundWait | null;
  lead: LeadStep;
  onViewSparks?: (() => void) | undefined;
}

function withoutTaskNames(
  background: BackgroundWait,
  tasks: readonly BackgroundTask[],
): BackgroundWait {
  const shown = new Set(tasks.map((task) => task.title));
  return { ...background, names: background.names.filter((name) => !shown.has(name)) };
}

const NO_TASKS: readonly BackgroundTask[] = [];

export function TurnActivity({
  run,
  subagents,
  tasks = NO_TASKS,
  working,
  waiting,
  background,
  lead,
  onViewSparks,
}: TurnActivityProps) {
  const running = working && !waiting;
  const busy = background !== null && background.agents + background.tasks > 0;
  const stripStops =
    running && tasks.length > 0 && (busy || tasks.some((task) => task.state === 'running'));
  return (
    <>
      <BackgroundStrip runId={run.id} tasks={tasks} working={stripStops} />
      {running &&
        (background ? (
          <BackgroundWork
            runId={run.id}
            background={withoutTaskNames(background, tasks)}
            stoppable={!stripStops}
          />
        ) : (
          <WorkingLine
            run={run}
            step={lead.repeatsRow ? { label: 'Working', since: null } : lead}
            onViewSparks={onViewSparks}
          />
        ))}
      <SubagentsLine runId={run.id} rows={subagents} live={working} leadModel={modelOf(run)} />
    </>
  );
}
