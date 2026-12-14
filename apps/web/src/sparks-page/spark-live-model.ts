import {
  TEAMMATE_STATE_LABELS,
  TEAMMATE_WORKING_IN_MAX,
  providerName,
  type SparkActivity,
  type SparkRequestedBy,
  type TeammateView,
  type TeammateWork,
  type TeammateWorkKind,
} from '@spark-outpost/contracts';
import type { ModelNamer } from '../tasks/model-names.ts';
import { sparkLook } from '../teammates/face-style.ts';
import { relativeTime } from '../ui/relative-time.ts';

type LiveSpark = Pick<
  TeammateView,
  'state' | 'running' | 'needsYou' | 'workingIn' | 'lastActivity' | 'foundSomething'
>;

type ChipSpark = Pick<TeammateView, 'state' | 'running' | 'foundSomething'>;

export function showsFound(spark: Pick<TeammateView, 'state' | 'foundSomething'>): boolean {
  return sparkLook(spark.state, { found: spark.foundSomething > 0 }) === 'found';
}

export function runningLabel(running: number): string {
  return `${running} running`;
}

export function stateLine(spark: Pick<TeammateView, 'state' | 'running'>): string {
  const word = TEAMMATE_STATE_LABELS[spark.state];
  const alone = spark.state === 'working' ? 1 : 0;
  return spark.running > alone ? `${word} · ${runningLabel(spark.running)}` : word;
}

export function chipLine(spark: ChipSpark): string {
  return showsFound(spark) ? `${stateLine(spark)} · found something` : stateLine(spark);
}

function foundLine(found: number): string {
  return found === 1
    ? 'One of my checks found something.'
    : `${found} of my checks found something.`;
}

export function needsYouLine(count: number): string {
  return count === 1 ? '1 item is waiting for you' : `${count} items are waiting for you`;
}

function placesLine(running: number, first: TeammateWork | undefined): string {
  if (running === 1 && first) return `I’m working in ${first.conversationTitle}.`;
  return `I’m working in ${running} places.`;
}

export function statusLine(spark: LiveSpark, now: number): string {
  if (spark.state === 'needs_you') {
    return spark.needsYou > 1
      ? `I’m waiting for you in ${spark.needsYou} places.`
      : 'I’m waiting for you.';
  }
  if (spark.state === 'working') return placesLine(spark.running, spark.workingIn[0]);
  if (spark.state === 'failed') return 'My last run failed.';
  if (showsFound(spark)) return foundLine(spark.foundSomething);
  if (spark.state === 'done') return 'I finished. The result is waiting to be read.';
  const last = spark.lastActivity;
  return last
    ? `Nothing running. Last chat: ${last.title}, ${relativeTime(last.at, now)}.`
    : 'Nothing running.';
}

const WORK_WORDS: Record<TeammateWorkKind, string> = {
  chat: 'Chat',
  job: '@ job',
  step: 'Workflow step',
  check: 'Scheduled check',
};

export function workKindLine(work: Pick<TeammateWork, 'kind' | 'workflowName'>): string {
  const word = WORK_WORDS[work.kind];
  if (!work.workflowName || work.kind === 'chat' || work.kind === 'job') return word;
  return work.kind === 'step' ? `${word} in ${work.workflowName}` : `${word}: ${work.workflowName}`;
}

export function workLine(work: TeammateWork): string {
  return `${workKindLine(work)} · ${work.projectName ?? 'No camp'}`;
}

export function shownWork(spark: Pick<TeammateView, 'workingIn'>): readonly TeammateWork[] {
  return spark.workingIn.slice(0, TEAMMATE_WORKING_IN_MAX);
}

export function moreWorkLine(spark: Pick<TeammateView, 'running' | 'workingIn'>): string | null {
  const hidden = spark.running - shownWork(spark).length;
  return hidden > 0 ? `and ${hidden} more` : null;
}

const REQUESTERS: Record<SparkRequestedBy, string> = {
  user: 'you',
  agent: 'a chat’s agent',
  assistant: 'Ask Spark',
  workflow: 'a workflow',
  trigger: 'a trigger',
  schedule: 'a schedule',
};

export function requestedByLine(requestedBy: SparkRequestedBy): string {
  return `Asked by ${REQUESTERS[requestedBy]}`;
}

export function agentLine(
  entry: Pick<SparkActivity, 'provider' | 'model'>,
  nameModel: ModelNamer,
): string {
  if (!entry.provider) return 'Default agent';
  return `${providerName(entry.provider)} · ${nameModel(entry.provider, entry.model)}`;
}
