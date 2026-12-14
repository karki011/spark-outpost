import type { BackgroundWait, BusyEnterAction } from '@spark-outpost/contracts';
import { waitedOnText } from '../wait-label.ts';
import { SEND_CHOICES, choiceKey, modifiedEnter, otherAction } from './send-choice.ts';
import { sentenceStart, sparkReader, sparksText } from './spark-wait.ts';

export type BusyWait =
  | { kind: 'turn' }
  | { kind: 'agents'; count: number; background: BackgroundWait | null }
  | { kind: 'sparks'; names: readonly string[] };

export interface BusyFacts {
  wait: BusyWait;
  agent: string;
  queued: number;
}

export const TURN_FACTS: BusyFacts = { wait: { kind: 'turn' }, agent: 'the agent', queued: 0 };

export function busyWait(
  sparks: readonly string[],
  waitingOn: number,
  background: BackgroundWait | null,
): BusyWait {
  if (sparks.length > 0) return { kind: 'sparks', names: sparks };
  if (waitingOn > 0) return { kind: 'agents', count: waitingOn, background };
  return { kind: 'turn' };
}

function waitedFor(wait: BusyWait): string | null {
  if (wait.kind === 'agents') return waitedOnText(wait.count, wait.background);
  if (wait.kind === 'sparks') return sparksText(wait.names);
  return null;
}

function keyPhrase(action: BusyEnterAction, { wait, agent }: BusyFacts): string {
  if (wait.kind === 'turn') return SEND_CHOICES[action].hint;
  if (action === 'queue') return wait.kind === 'sparks' ? `queue for ${agent}` : 'queue';
  const reader = wait.kind === 'sparks' ? sparkReader(wait.names) : agent;
  return `send to ${reader} now`;
}

export function busyHint(
  preferred: BusyEnterAction,
  mac: boolean,
  facts: BusyFacts,
  compact = false,
): string {
  const other = otherAction(preferred);
  const keys = `Enter to ${keyPhrase(preferred, facts)} · ${modifiedEnter(mac)} to ${keyPhrase(other, facts)}`;
  if (compact) return keys;
  const waited = waitedFor(facts.wait);
  return waited ? `${sentenceStart(facts.agent)} is waiting on ${waited} · ${keys}` : keys;
}

function queuedText(count: number): string {
  return count === 1 ? '1 queued message' : `${count} queued messages`;
}

function baseNote(action: BusyEnterAction, { wait, agent }: BusyFacts): string {
  if (wait.kind === 'agents') {
    return action === 'now'
      ? `Reaches ${agent} while it waits, or joins the queue`
      : `Reaches ${agent} in order while it waits, or when this turn ends`;
  }
  if (wait.kind === 'sparks') {
    return action === 'now'
      ? `${sentenceStart(sparkReader(wait.names))} reads it at its next step`
      : `Sends to ${agent} when this turn ends`;
  }
  return SEND_CHOICES[action].note;
}

export function choiceNote(action: BusyEnterAction, facts: BusyFacts): string {
  const note = baseNote(action, facts);
  if (action !== 'now' || facts.queued === 0) return note;
  return `${note} · goes ahead of ${queuedText(facts.queued)}`;
}

function titleNote(action: BusyEnterAction, facts: BusyFacts): string {
  const note = choiceNote(action, facts);
  const { wait } = facts;
  const named = wait.kind === 'sparks' && wait.names.length === 1;
  if (named && note.startsWith(wait.names[0]!)) return note;
  return note.charAt(0).toLowerCase() + note.slice(1);
}

export function choiceTitle(
  action: BusyEnterAction,
  preferred: BusyEnterAction,
  mac: boolean,
  facts: BusyFacts = TURN_FACTS,
): string {
  const key = choiceKey(action, preferred, mac);
  return `${SEND_CHOICES[action].label}: ${titleNote(action, facts)} (${key})`;
}

export function busyButtonTitle(
  preferred: BusyEnterAction,
  mac: boolean,
  facts: BusyFacts = TURN_FACTS,
): string {
  const other = otherAction(preferred);
  const otherKey = `${modifiedEnter(mac)} to ${keyPhrase(other, facts)}`;
  return `${choiceTitle(preferred, preferred, mac, facts)} · ${otherKey}`;
}

export function busyPlaceholder(preferred: BusyEnterAction, { wait, agent }: BusyFacts): string {
  if (wait.kind === 'sparks') {
    return preferred === 'now'
      ? `Send a message to ${sparkReader(wait.names)}`
      : `Queue a message for ${agent}, waiting on ${sparksText(wait.names)}`;
  }
  if (preferred === 'queue') return 'Queue a message for when this turn ends';
  return wait.kind === 'agents' ? `Message ${agent}` : 'Send a message to the running turn';
}
