import type { BackgroundTask, BackgroundWait, Run, SubagentRow } from '@spark-outpost/contracts';
import { modelOf } from '../../crew/chat-agent.ts';
import { BackgroundWork } from '../BackgroundWork.tsx';
import { BackgroundStrip } from '../background/BackgroundStrip.tsx';
import { backgroundNote } from '../background/background-note.ts';
import { SubagentsLine } from '../subagents/SubagentsLine.tsx';
import { WorkingLine } from './TurnParts.tsx';
import { backgroundStep, type LeadStep } from './live-label.ts';
import type { LineStops } from './use-line-stops.ts';

interface TurnActivityProps {
  run: Run;
  subagents: readonly SubagentRow[];
  tasks?: readonly BackgroundTask[];
  working: boolean;
  waiting: boolean;
  background: BackgroundWait | null;
  lead: LeadStep;
  onViewSparks?: (() => void) | undefined;
  stops?: LineStops | undefined;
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
  stops,
}: TurnActivityProps) {
  const running = working && !waiting;
  const busy = background !== null && background.agents + background.tasks > 0;
  const note = background ? backgroundNote(background, tasks) : null;
  const stripStops =
    running && tasks.length > 0 && (busy || tasks.some((task) => task.state === 'running'));
  const step = background ? backgroundStep(background.tasks, tasks) : null;
  const crew = !step && subagents.some((row) => row.state === 'working');
  const current = lead.repeatsRow && !crew ? { ...lead, label: 'Working', since: null } : lead;
  return (
    <>
      <BackgroundStrip
        runId={run.id}
        tasks={tasks}
        working={stripStops}
        compact={running && !note && Boolean(step && stops)}
      />
      {running &&
        (note ? (
          <BackgroundWork runId={run.id} background={note} stoppable={!stripStops} />
        ) : (
          <WorkingLine
            run={run}
            step={step ?? current}
            crew={crew}
            onViewSparks={onViewSparks}
            stops={stops}
          />
        ))}
      <SubagentsLine runId={run.id} rows={subagents} live={working} leadModel={modelOf(run)} />
    </>
  );
}
