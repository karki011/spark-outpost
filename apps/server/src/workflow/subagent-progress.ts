import {
  BACKGROUND_COMMAND_MAX,
  BACKGROUND_SUMMARY_MAX,
  BACKGROUND_TASK,
  BACKGROUND_TITLE_MAX,
  BACKGROUND_NAME_MAX,
  BACKGROUND_NAMES_SHOWN,
  EventType,
  ownSubagentMetadata,
  SUBAGENTS_ACTIVITY,
  SUBAGENT_REPORT,
  type BackgroundTask,
  type BackgroundWait,
  type RunEvent,
  type SubagentReport,
} from '@spark-outpost/contracts';
import type { ProviderOutput } from '../providers/provider.ts';
import { runEvents } from './run-events.ts';

export interface SubagentProgress {
  observe(output: ProviderOutput): RunEvent[];
}

interface ProgressOptions {
  storable: (text: string) => string;
  now?: () => number;
}

const END_MESSAGES = { failed: 'The sub-agent failed.', cancelled: 'Stopped.' } as const;

function backgroundTaskEvent(
  output: ProviderOutput,
  storable: (text: string) => string,
): RunEvent[] {
  if (output.kind !== 'background_task') return [];
  const { task } = output;
  const title = storable(task.title).slice(0, BACKGROUND_TITLE_MAX);
  const command = task.command ? storable(task.command).slice(0, BACKGROUND_COMMAND_MAX) : '';
  const summary = task.summary ? storable(task.summary).slice(0, BACKGROUND_SUMMARY_MAX) : '';
  const value: BackgroundTask = {
    id: task.id,
    title: title || command || 'Background task',
    ...(command ? { command } : {}),
    ...(task.toolCallId ? { toolCallId: task.toolCallId } : {}),
    state: task.state,
    canStop: task.canStop,
    hasOutput: task.outputFile !== undefined,
    startedAt: task.startedAt,
    ...(task.endedAt !== undefined ? { endedAt: task.endedAt } : {}),
    ...(summary ? { summary } : {}),
    ...(task.exitCode !== undefined ? { exitCode: task.exitCode } : {}),
  };
  return [{ type: EventType.CUSTOM, name: BACKGROUND_TASK, value }];
}

export function createSubagentProgress({
  storable,
  now = Date.now,
}: ProgressOptions): SubagentProgress {
  const working = new Set<string>();
  let ownOpen = 0;
  let background: BackgroundWait | null = null;
  let agentWorks = false;
  let agentWrites = false;
  let shown = '';

  const lifecycle = (output: ProviderOutput): RunEvent[] => {
    if (output.kind === 'subagent_started') {
      if (working.has(output.id)) return [];
      working.add(output.id);
      const task = storable(output.task);
      return [
        {
          type: EventType.SUBAGENT_STARTED,
          subagentRunId: output.id,
          name: storable(output.name),
          ...(task ? { description: task } : {}),
          ...(output.parentId ? { parentSubagentRunId: output.parentId } : {}),
          timestamp: now(),
          metadata: ownSubagentMetadata(output.canStop === true),
        },
      ];
    }
    if (output.kind !== 'subagent_finished' || !working.delete(output.id)) return [];
    if (output.state === 'done') {
      return [
        {
          type: EventType.SUBAGENT_FINISHED,
          subagentRunId: output.id,
          outcome: { type: 'success' },
          timestamp: now(),
        },
      ];
    }
    return [
      {
        type: EventType.SUBAGENT_ERROR,
        subagentRunId: output.id,
        message: END_MESSAGES[output.state],
        code: output.state,
        timestamp: now(),
      },
    ];
  };

  const reported = (output: ProviderOutput): RunEvent[] => {
    if (output.kind !== 'subagent_report') return [];
    const { usage, files, commands, message, summary } = output.report;
    const { tokens, toolUses, durationMs, turns, model, effort, costUsd } = usage ?? {};
    const shown = { tokens, toolUses, durationMs, turns, model, effort, costUsd };
    const known = Object.fromEntries(
      Object.entries(shown).filter(([, value]) => value !== undefined),
    );
    const report: SubagentReport = {
      id: output.id,
      ...(Object.keys(known).length > 0 ? { usage: known } : {}),
      ...(files?.length ? { files } : {}),
      ...(commands?.length ? { commands: commands.map(storable) } : {}),
      ...(message ? { message: storable(message) } : {}),
      ...(summary ? { summary: storable(summary) } : {}),
    };
    return [{ type: EventType.CUSTOM, name: SUBAGENT_REPORT, value: report }];
  };

  const countOwn = (output: ProviderOutput) => {
    const own =
      (output.kind === 'step_started' || output.kind === 'step_finished') &&
      !output.subagent &&
      !output.waits;
    if (!own) return;
    ownOpen = output.kind === 'step_started' ? ownOpen + 1 : Math.max(0, ownOpen - 1);
  };

  const noteWriting = (output: ProviderOutput) => {
    if (output.kind === 'text_delta') agentWrites = true;
    const waits = output.kind === 'step_started' && !output.subagent && output.waits === true;
    if (waits) agentWorks = false;
    if (waits || output.kind === 'subagent_started' || output.kind === 'background_work')
      agentWrites = false;
  };

  const noteBackground = (output: ProviderOutput) => {
    if (output.kind !== 'background_work') return;
    const { agents, tasks, wakesAt } = output;
    const names = output.names
      .slice(0, BACKGROUND_NAMES_SHOWN)
      .map((name) => storable(name).slice(0, BACKGROUND_NAME_MAX));
    agentWorks = output.agentWorks === true;
    const sleeps = wakesAt === undefined ? {} : { wakesAt };
    background = agents + tasks > 0 || wakesAt ? { agents, tasks, names, ...sleeps } : null;
  };

  const wait = (): { waitingOn: number; background?: BackgroundWait } => {
    const busy = agentWorks || agentWrites || ownOpen > 0;
    if (background) {
      const sleeping = background.wakesAt === undefined ? 0 : 1;
      const waitingOn = busy ? 0 : background.agents + background.tasks + sleeping;
      return { waitingOn, background };
    }
    return { waitingOn: busy ? 0 : working.size };
  };

  return {
    observe(output) {
      const events = [
        ...lifecycle(output),
        ...reported(output),
        ...backgroundTaskEvent(output, storable),
      ];
      countOwn(output);
      noteBackground(output);
      noteWriting(output);
      const content = wait();
      const key = JSON.stringify(content);
      if (key === shown || (shown === '' && content.waitingOn === 0)) return events;
      shown = key;
      return [...events, runEvents.activity(SUBAGENTS_ACTIVITY, SUBAGENTS_ACTIVITY, content)];
    },
  };
}
