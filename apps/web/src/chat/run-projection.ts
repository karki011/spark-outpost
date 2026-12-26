import {
  EventType,
  MODEL_SWITCH_ACTIVITY,
  STEP_END_PREFIXES,
  ORCHESTRATION_ACTIVITY,
  TODO_ACTIVITY,
  TOOL_REPEAT_ACTIVITY,
  applyBackgroundTaskEvent,
  applySubagentEvent,
  emptySubagentRoster,
  isTurnWatch,
  modelSwitchSchema,
  orchestrationSchema,
  stepMark,
  todoActivitySchema,
  toolRepeatSchema,
  toolRepeatText,
  type Approval,
  type ModelSwitch,
  type Orchestration,
  type PlanEntry,
  type AgentTerminalStarted,
  type RunEvent,
  type StepDiff,
  type StepEnd,
  type SubagentRoster,
  type BackgroundTask,
} from '@spark-outpost/contracts';
import { applyApprovalEvent, requestedApprovalId } from './approvals/approval-events.ts';
import { applyAgentTerminalEvent } from './commands/agent-terminal-model.ts';
import { applyCommandEvent, type LiveCommand } from './commands/command-model.ts';
import { initialReplyStart, replyStartAfter, type ReplyStart } from './prompt-wait.ts';
import {
  initialReplyStream,
  withTextDelta,
  withTextEnd,
  type ReplyStream,
} from './publish/reply-stream.ts';

export type LiveRunStatus = 'connecting' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export interface StepAnchor {
  textOffset?: number | undefined;
  textBefore?: string | undefined;
  textHeld?: number | undefined;
}

export interface StepTimes {
  startedAt?: number | undefined;
  finishedAt?: number | undefined;
}

export interface StepTool {
  toolKind?: string | undefined;
  toolName?: string | undefined;
  target?: string | undefined;
  diffs?: StepDiff[] | undefined;
}

export interface RunStep extends StepAnchor, StepTimes, StepTool {
  name: string;
  done: boolean;
  toolCallId?: string | undefined;
  reasoningId?: string | undefined;
  thought?: string | undefined;
  subagent?: boolean | undefined;
  waits?: boolean | undefined;
}

export type StepStatus = 'done' | 'failed' | 'stopped' | 'open';

export interface StepView extends StepAnchor, StepTimes, StepTool {
  name: string;
  status: StepStatus;
  toolCallId?: string | undefined;
  reasoningId?: string | undefined;
  thought?: string | undefined;
  subagent?: boolean | undefined;
  waits?: boolean | undefined;
}

function thinkingOf(step: RunStep): Pick<StepView, 'reasoningId' | 'thought'> {
  return {
    ...(step.reasoningId ? { reasoningId: step.reasoningId } : {}),
    ...(step.thought === undefined ? {} : { thought: step.thought }),
  };
}

function startedStep(event: Extract<RunEvent, { type: typeof EventType.STEP_STARTED }>): RunStep {
  const { toolCallId, waits, textOffset, textBefore, textHeld, toolKind, toolName, target } =
    stepMark(event);
  return {
    name: event.stepName,
    done: false,
    ...(toolCallId ? { toolCallId } : {}),
    ...(waits ? { waits: true } : {}),
    ...(event.subagentRunId ? { subagent: true } : {}),
    ...(textOffset === undefined ? {} : { textOffset, textBefore, textHeld }),
    ...(event.timestamp === undefined ? {} : { startedAt: event.timestamp }),
    ...(toolKind ? { toolKind } : {}),
    ...(toolName ? { toolName } : {}),
    ...(target ? { target } : {}),
  };
}

function toolOf(step: StepTool): StepTool {
  return {
    ...(step.toolKind ? { toolKind: step.toolKind } : {}),
    ...(step.toolName ? { toolName: step.toolName } : {}),
    ...(step.target ? { target: step.target } : {}),
    ...(step.diffs ? { diffs: step.diffs } : {}),
  };
}

function anchorOf(step: StepAnchor): StepAnchor {
  return step.textOffset === undefined
    ? {}
    : { textOffset: step.textOffset, textBefore: step.textBefore, textHeld: step.textHeld };
}

function timesOf(step: StepTimes): StepTimes {
  return {
    ...(step.startedAt === undefined ? {} : { startedAt: step.startedAt }),
    ...(step.finishedAt === undefined ? {} : { finishedAt: step.finishedAt }),
  };
}

function finishStep(
  steps: readonly RunStep[],
  event: Extract<RunEvent, { type: typeof EventType.STEP_FINISHED }>,
): RunStep[] {
  const { toolCallId, interrupted } = stepMark(event);
  if (interrupted) return [...steps];
  const called = toolCallId
    ? steps.findIndex((step) => !step.done && step.toolCallId === toolCallId)
    : -1;
  const index =
    called >= 0 ? called : steps.findIndex((step) => !step.done && step.name === event.stepName);
  const finishedAt = event.timestamp === undefined ? {} : { finishedAt: event.timestamp };
  const { target, toolName, diffs } = stepMark(event);
  return steps.map((step, position) =>
    position === index
      ? {
          ...step,
          done: true,
          ...finishedAt,
          ...(target && !step.target ? { target } : {}),
          ...(toolName && !step.toolName ? { toolName } : {}),
          ...(diffs && !step.diffs ? { diffs } : {}),
        }
      : step,
  );
}

function withThought(steps: readonly RunStep[], reasoningId: string, delta: string): RunStep[] {
  return steps.map((step) =>
    step.reasoningId === reasoningId ? { ...step, thought: (step.thought ?? '') + delta } : step,
  );
}

function startThought(steps: readonly RunStep[], reasoningId: string): RunStep[] {
  const last = steps.at(-1);
  if (!last || last.done) return [...steps];
  return [...steps.slice(0, -1), { ...last, reasoningId, thought: '' }];
}

export function shownSteps(
  stream: Pick<RunProjection, 'steps'>,
  persisted: readonly RunStep[],
  leads: boolean,
): readonly RunStep[] {
  if (leads || persisted.length === 0) return stream.steps;
  const live = new Map(
    stream.steps.flatMap((step) =>
      step.reasoningId && step.thought !== undefined ? [[step.reasoningId, step.thought]] : [],
    ),
  );
  if (live.size === 0) return persisted;
  return persisted.map((step) => {
    const thought = step.reasoningId ? live.get(step.reasoningId) : undefined;
    return thought === undefined ? step : { ...step, thought };
  });
}

function endOf(name: string): { end: StepEnd; step: string } | null {
  for (const end of ['failed', 'stopped'] as const) {
    const prefix = STEP_END_PREFIXES[end];
    if (name.startsWith(prefix)) return { end, step: name.slice(prefix.length) };
  }
  return null;
}

export function viewSteps(steps: readonly RunStep[]): StepView[] {
  const views: StepView[] = [];
  for (const step of steps) {
    const ended = endOf(step.name);
    const endedStep = ended
      ? views.findLast((view) => view.name === ended.step && view.status === 'done')
      : undefined;
    if (ended && endedStep) {
      endedStep.status = ended.end;
      continue;
    }
    views.push({
      name: step.name,
      status: step.done ? 'done' : 'open',
      ...(step.toolCallId ? { toolCallId: step.toolCallId } : {}),
      ...anchorOf(step),
      ...timesOf(step),
      ...toolOf(step),
      ...thinkingOf(step),
      ...(step.subagent ? { subagent: true } : {}),
      ...(step.waits ? { waits: true } : {}),
    });
  }
  return views;
}

export interface RunProjection extends ReplyStream, ReplyStart {
  status: LiveRunStatus;
  steps: RunStep[];
  error: string | null;
  lastSeq: number;
  lastAt: number | null;
  writing: boolean;
  approvals: readonly Approval[];
  approvalAt: Readonly<Record<string, number>>;
  orchestration: Orchestration | null;
  modelSwitch: ModelSwitch | null;
  commands: readonly LiveCommand[];
  terminals: readonly AgentTerminalStarted[];
  subagents: SubagentRoster;
  backgroundTasks: readonly BackgroundTask[];
  todo: readonly PlanEntry[] | null;
  repeating: string | null;
}

export const initialRunProjection: RunProjection = {
  ...initialReplyStream,
  ...initialReplyStart,
  status: 'connecting',
  steps: [],
  error: null,
  lastSeq: 0,
  lastAt: null,
  writing: false,
  approvals: [],
  approvalAt: {},
  orchestration: null,
  modelSwitch: null,
  commands: [],
  terminals: [],
  subagents: emptySubagentRoster,
  backgroundTasks: [],
  todo: null,
  repeating: null,
};

function withApprovalAt(
  state: RunProjection,
  event: { name: string; value: unknown },
): Readonly<Record<string, number>> {
  const id = requestedApprovalId(event);
  if (id === null || id in state.approvalAt) return state.approvalAt;
  return { ...state.approvalAt, [id]: state.text.length };
}

function writingAfter(writing: boolean, event: RunEvent): boolean {
  switch (event.type) {
    case EventType.TEXT_MESSAGE_CONTENT:
      return event.subagentRunId ? writing : true;
    case EventType.TEXT_MESSAGE_END:
      return event.subagentRunId ? writing : false;
    case EventType.STEP_STARTED:
    case EventType.REASONING_START:
      return event.subagentRunId ? writing : false;
    case EventType.RUN_FINISHED:
    case EventType.RUN_ERROR:
      return false;
    default:
      return writing;
  }
}

export function applyRunEvent(state: RunProjection, seq: number, event: RunEvent): RunProjection {
  if (seq <= state.lastSeq || isTurnWatch(event)) return state;
  const subagents = applySubagentEvent(state.subagents, event);
  const backgroundTasks = applyBackgroundTaskEvent(state.backgroundTasks, event);
  const lastAt = typeof event.timestamp === 'number' ? event.timestamp : null;
  const writing = writingAfter(state.writing, event);
  const next = {
    ...state,
    ...replyStartAfter(state, event),
    lastSeq: seq,
    lastAt,
    writing,
    subagents,
    backgroundTasks,
  };
  switch (event.type) {
    case EventType.RUN_STARTED:
      return { ...next, status: 'running' };
    case EventType.STEP_STARTED:
      return { ...next, steps: [...state.steps, startedStep(event)] };
    case EventType.STEP_FINISHED:
      return { ...next, steps: finishStep(state.steps, event) };
    case EventType.REASONING_START:
      return { ...next, steps: startThought(state.steps, event.messageId) };
    case EventType.REASONING_MESSAGE_CONTENT:
      return { ...next, steps: withThought(state.steps, event.messageId, event.delta) };
    case EventType.TEXT_MESSAGE_CONTENT:
      return event.subagentRunId ? next : withTextDelta(next, event.messageId, event.delta);
    case EventType.TEXT_MESSAGE_END: {
      if (event.subagentRunId) return next;
      const started = {
        commands: state.commands.length,
        terminals: state.terminals.length,
        at: event.timestamp ?? null,
      };
      return withTextEnd(next, event.messageId, started);
    }
    case EventType.RUN_FINISHED:
      return { ...next, status: event.outcome?.type === 'cancelled' ? 'cancelled' : 'succeeded' };
    case EventType.RUN_ERROR:
      return { ...next, status: 'failed', error: event.message };
    case EventType.ACTIVITY_SNAPSHOT: {
      if (
        event.activityType === 'spark.reply.replace' &&
        !event.subagentRunId &&
        typeof event.content.text === 'string'
      ) {
        if (event.messageId === state.replyId) return { ...next, text: event.content.text };
        if (event.messageId === state.publishId)
          return { ...next, publishText: event.content.text };
      }
      if (event.activityType === 'spark.thought.replace') {
        return {
          ...next,
          steps: state.steps.map((step) =>
            step.reasoningId === event.messageId ? { ...step, thought: '' } : step,
          ),
        };
      }
      if (event.activityType === MODEL_SWITCH_ACTIVITY) {
        const change = modelSwitchSchema.safeParse(event.content);
        return change.success ? { ...next, modelSwitch: change.data } : next;
      }
      if (event.activityType === TODO_ACTIVITY) {
        const list = todoActivitySchema.safeParse(event.content);
        return list.success ? { ...next, todo: list.data.entries } : next;
      }
      if (event.activityType === TOOL_REPEAT_ACTIVITY) {
        const repeat = toolRepeatSchema.safeParse(event.content);
        return repeat.success ? { ...next, repeating: toolRepeatText(repeat.data) } : next;
      }
      if (event.activityType !== ORCHESTRATION_ACTIVITY) return next;
      const parsed = orchestrationSchema.safeParse(event.content);
      return parsed.success ? { ...next, orchestration: parsed.data } : next;
    }
    case EventType.CUSTOM:
      return {
        ...next,
        approvals: applyApprovalEvent(state.approvals, event),
        approvalAt: withApprovalAt(state, event),
        commands: applyCommandEvent(state.commands, event),
        terminals: applyAgentTerminalEvent(state.terminals, event),
      };
    default:
      return next;
  }
}

export function streamLeads(stream: RunProjection, finished: boolean): boolean {
  if (!finished) return true;
  const catchingUp = stream.status === 'connecting' || stream.status === 'running';
  return catchingUp && stream.lastSeq > 0;
}

export function shownText(
  stream: RunProjection,
  persisted: string | undefined,
  finished: boolean,
): string {
  if (streamLeads(stream, finished) || !persisted) return stream.text;
  return persisted;
}
