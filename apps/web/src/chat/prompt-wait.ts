import {
  COMMAND_STARTED,
  EventType,
  PLAN_DRAFT_ACTIVITY,
  PROMPT_SENT_ACTIVITY,
  TODO_ACTIVITY,
  promptSentSchema,
  type RunEvent,
} from '@spark-outpost/contracts';
import { stepKind } from './status/step-activity.ts';

export interface PromptWait {
  agent: string;
  since: number | null;
}

export interface ReplyStart {
  prompt: PromptWait | null;
  replied: boolean;
}

export const initialReplyStart: ReplyStart = { prompt: null, replied: false };

const REPLIED: ReplyStart = { prompt: null, replied: true };

function promptSent(event: RunEvent): PromptWait | null {
  if (event.type !== EventType.ACTIVITY_SNAPSHOT || event.activityType !== PROMPT_SENT_ACTIVITY)
    return null;
  if (event.subagentRunId) return null;
  const sent = promptSentSchema.safeParse(event.content);
  if (!sent.success) return null;
  return { agent: sent.data.agent, since: event.timestamp ?? null };
}

const PLAN_ACTIVITY = 'plan';
const REPLY_ACTIVITIES: ReadonlySet<string> = new Set([
  TODO_ACTIVITY,
  PLAN_ACTIVITY,
  PLAN_DRAFT_ACTIVITY,
]);

function startsReply(event: RunEvent, prompted: boolean): boolean {
  switch (event.type) {
    case EventType.TEXT_MESSAGE_CONTENT:
    case EventType.REASONING_START:
    case EventType.TOOL_CALL_START:
      return !event.subagentRunId;
    case EventType.STEP_STARTED:
      return !event.subagentRunId && (prompted || stepKind(event.stepName) === 'think');
    case EventType.ACTIVITY_SNAPSHOT:
      return prompted && !event.subagentRunId && REPLY_ACTIVITIES.has(event.activityType);
    case EventType.CUSTOM:
      return event.name === COMMAND_STARTED;
    default:
      return false;
  }
}

export function replyStartAfter(state: ReplyStart, event: RunEvent): ReplyStart {
  if (state.replied) return state;
  if (startsReply(event, state.prompt !== null)) return REPLIED;
  const prompt = promptSent(event);
  return prompt ? { prompt, replied: false } : state;
}

export function awaitsReply(
  stream: ReplyStart & { lastSeq: number },
  shown: { steps: number; text: string; todo: boolean },
): boolean {
  if (stream.replied) return false;
  return stream.lastSeq > 0 || (shown.steps === 0 && shown.text === '' && !shown.todo);
}
