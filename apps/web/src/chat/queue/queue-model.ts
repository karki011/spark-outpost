import {
  PLAN_CHANGE_QUEUED_NOTE,
  startsWithCommand,
  type AgentCommand,
  type QueuedMessage,
  type Run,
} from '@spark-outpost/contracts';

export type QueueMode = 'waiting' | 'agent-waits' | 'paused' | 'held' | 'next';

export function queueMode(
  runningWaitsOn: number | null,
  runs: readonly Pick<Run, 'status'>[] = [],
  sparkPaused: boolean,
): QueueMode {
  if (runningWaitsOn !== null) {
    return runningWaitsOn > 0 && !sparkPaused ? 'agent-waits' : 'waiting';
  }
  if (sparkPaused) return 'held';
  const last = runs.at(-1)?.status;
  return !last || last === 'succeeded' ? 'next' : 'paused';
}

export function queuedCount(count: number): string {
  return `${count} queued`;
}

export function queueNote(mode: QueueMode, count: number): string {
  if (mode === 'paused') return 'Paused because the last turn stopped. Send one now to go on.';
  if (mode === 'held') return 'Held while Spark is paused. Send one now to go on.';
  if (mode === 'next') return 'Sending the next one…';
  return count === 1 ? 'Sends when this turn ends' : 'Send in order when this turn ends';
}

type Authored = Pick<QueuedMessage, 'sparkRuleCardId' | 'origin' | 'fromChat' | 'threadNote'>;

export function typedByUser(item: Authored): boolean {
  return !item.sparkRuleCardId && !item.origin;
}

const FIRST_PLAN_CHANGE_NOTE = 'Will ask for the first change when the plan is ready';

type Queued = Authored & Pick<QueuedMessage, 'content' | 'paused' | 'reachesWaitingAgent'>;

type Commands = readonly Pick<AgentCommand, 'name'>[];

function goesWhileAgentWaits(items: readonly Queued[], commands: Commands): boolean {
  const first = items.find(typedByUser);
  return first !== undefined && !startsWithCommand(first.content, commands);
}

function usersOwn(item: Authored): boolean {
  return item.origin !== 'chat' && item.origin !== 'workflow';
}

function threadWordsAgentTakes(items: readonly Queued[]): number {
  const firstOwn = items.findIndex(usersOwn);
  const ahead = firstOwn < 0 ? items : items.slice(0, firstOwn);
  return ahead.filter((item) => item.reachesWaitingAgent === true).length;
}

function reportsNote(reports: number, count: number): string {
  if (reports < count) {
    return 'Your threads’ messages reach the agent as soon as it can take them; the rest when this turn ends';
  }
  return count === 1
    ? 'Reaches the agent as soon as it can take it, at the latest when this turn ends'
    : 'Reach the agent in order as soon as it can take them, at the latest when this turn ends';
}

export function goesOn<Item extends Pick<QueuedMessage, 'paused'>>(items: readonly Item[]): Item[] {
  return items.filter((item) => !item.paused);
}

export function stripNote(
  mode: QueueMode,
  items: readonly Queued[],
  nextChangesPlan = false,
  commands: Commands = [],
): string {
  if (mode === 'paused' || mode === 'held') return queueNote(mode, items.length);
  const going = goesOn(items);
  if (going.length === 0) return 'Paused because you stopped a turn. Send one now to go on.';
  const reports = threadWordsAgentTakes(items);
  const note = goingNote(mode, going, nextChangesPlan, commands, reports);
  const paused = items.length - going.length;
  return paused === 0 ? note : `${note} · ${paused} paused`;
}

function goingNote(
  mode: QueueMode,
  items: readonly Queued[],
  nextChangesPlan: boolean,
  commands: Commands,
  reports: number,
): string {
  const turnRuns = mode === 'waiting' || mode === 'agent-waits';
  if (nextChangesPlan && turnRuns) {
    return items.length === 1 ? PLAN_CHANGE_QUEUED_NOTE : FIRST_PLAN_CHANGE_NOTE;
  }
  if (!turnRuns) return queueNote(mode, items.length);
  if (mode === 'agent-waits' && goesWhileAgentWaits(items, commands)) {
    return 'Sends to the agent while it waits';
  }
  if (reports > 0) return reportsNote(reports, items.length);
  return queueNote('waiting', items.length);
}

export function canEdit(item: Authored): boolean {
  return !item.sparkRuleCardId && item.origin !== 'chat' && item.origin !== 'workflow';
}

export function canSendNow(item: Queued, mode: QueueMode, commands: Commands): boolean {
  const turnRuns = mode === 'waiting' || mode === 'agent-waits';
  return item.origin !== 'chat' && !(turnRuns && startsWithCommand(item.content, commands));
}

const ORIGIN_TAGS: Record<NonNullable<QueuedMessage['origin']>, string> = {
  assistant: 'Ask Spark',
  voice: 'Spoken',
  pages: 'Tabs question',
  chat: 'From another chat',
  workflow: 'Workflow report',
};

const THREAD_TAGS: Record<NonNullable<QueuedMessage['threadNote']>, string> = {
  report: 'Thread report',
  wrap_up: 'Threads wrap-up',
  suggestion: 'Thread suggestion',
};

export function pausedTag(item: Pick<QueuedMessage, 'paused'>, mode: QueueMode): string | null {
  return item.paused && mode !== 'paused' && mode !== 'held' ? 'Paused' : null;
}

export function authorTag(item: Authored): string | null {
  if (item.sparkRuleCardId) return 'Retry';
  if (item.threadNote) return THREAD_TAGS[item.threadNote];
  if (item.origin === 'chat' && item.fromChat) return `From ${item.fromChat}`;
  return item.origin ? ORIGIN_TAGS[item.origin] : null;
}

export function movedIds(
  items: readonly Pick<QueuedMessage, 'id'>[],
  id: string,
  delta: -1 | 1,
): string[] | null {
  const ids = items.map((item) => item.id);
  const from = ids.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return null;
  [ids[from], ids[to]] = [ids[to]!, ids[from]!];
  return ids;
}

export function inOrder(items: readonly QueuedMessage[], ids: readonly string[]): QueuedMessage[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  return ids
    .flatMap((id) => byId.get(id) ?? [])
    .map((item, index) => ({ ...item, position: index + 1 }));
}

export function queuedItem(id: string, content: string, after: readonly QueuedMessage[]) {
  const last = after.at(-1)?.position ?? 0;
  return {
    id,
    content,
    position: last + 1,
    continueRunId: null,
    createdAt: new Date().toISOString(),
  } satisfies QueuedMessage;
}
