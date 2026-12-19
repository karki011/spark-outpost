import type { MemberMessageDelay, MemberMessageStatus } from '@spark-outpost/contracts';
import type { SteerOutcome } from '../providers/provider.ts';

export type AnswerPhase = 'running' | 'closing' | 'closed';
export type AnswerAction = 'accept' | 'accept_overdue' | 'hold' | 'refuse' | 'ignore';

export function answerAction(
  outcome: SteerOutcome,
  phase: AnswerPhase,
  stored: boolean,
): AnswerAction {
  if (phase === 'closed' || stored) return 'ignore';
  if (outcome === 'later') return phase === 'running' ? 'hold' : 'refuse';
  if (outcome === false) return 'refuse';
  return outcome === 'overdue' ? 'accept_overdue' : 'accept';
}

export interface HandOverFacts {
  unanswered: boolean;
  stored: boolean;
  promptFailed: boolean;
}

export function outcomeUnknown(facts: HandOverFacts): boolean {
  return (facts.unanswered && !facts.stored) || facts.promptFailed;
}

export type StopKind = 'none' | 'user' | 'spark';

export interface MessageFate {
  status: MemberMessageStatus;
  handed: boolean;
  delay: MemberMessageDelay | null;
  urgency: 'now' | 'next';
  kind: 'user' | 'ask';
  clock: number;
  acceptedAt: number | null;
  overdue: boolean;
  deliveredAt: number | null;
  read: boolean;
  unanswered: boolean;
  stored: boolean;
  promptFailed: boolean;
  stop: StopKind;
  lease: boolean;
  runEnded: boolean;
  sentOnItsOwn: number;
  resent: number;
  askRequeued: number;
  askEnded: boolean;
}

export type FateEvent =
  | { type: 'claimed' }
  | { type: 'answered'; outcome: SteerOutcome }
  | { type: 'no_answer_in_time' }
  | { type: 'stored' }
  | { type: 'prompt_sent' }
  | { type: 'prompt_failed' }
  | { type: 'delivery_written'; ok: boolean }
  | { type: 'step_observed' }
  | { type: 'deferred' }
  | { type: 'user_stop' }
  | { type: 'spark_interrupt'; forThis: boolean }
  | { type: 'run_end' }
  | { type: 'lease_lost' }
  | { type: 'crash_recovery' }
  | { type: 'recovery_cut_short' }
  | { type: 'leftover_dispatch' }
  | { type: 'ask_pass' }
  | { type: 'user_resend' };

export function newMessage(
  urgency: MessageFate['urgency'] = 'now',
  kind: MessageFate['kind'] = 'user',
): MessageFate {
  return {
    status: 'queued',
    handed: false,
    delay: null,
    urgency,
    kind,
    clock: 0,
    acceptedAt: null,
    overdue: false,
    deliveredAt: null,
    read: false,
    unanswered: false,
    stored: false,
    promptFailed: false,
    stop: 'none',
    lease: true,
    runEnded: false,
    sentOnItsOwn: 0,
    resent: 0,
    askRequeued: 0,
    askEnded: false,
  };
}

const heldOnly = (delay: MessageFate['delay']) => (delay === 'held' ? delay : null);
const isWaiting = (fate: MessageFate) => fate.status === 'queued' && fate.handed;
const isOpen = (fate: MessageFate) => isWaiting(fate) && fate.acceptedAt === null;
const missed = (fate: MessageFate, delay: MessageFate['delay'] = null): MessageFate => ({
  ...fate,
  status: 'missed',
  handed: false,
  delay,
});
const released = (fate: MessageFate, delay: MessageFate['delay']): MessageFate => ({
  ...fate,
  handed: false,
  unanswered: false,
  delay,
});

function claimed(fate: MessageFate): MessageFate {
  const fenced = !fate.lease || fate.runEnded || fate.stop === 'user';
  if (fenced || fate.status !== 'queued' || fate.handed) return fate;
  return { ...fate, handed: true, delay: heldOnly(fate.delay) };
}

function answered(fate: MessageFate, outcome: SteerOutcome): MessageFate {
  if (!isOpen(fate)) return fate;
  const action = answerAction(outcome, 'running', fate.stored);
  if (action === 'ignore') return fate;
  if (action === 'hold') return released(fate, 'held');
  if (action === 'refuse') return released(fate, heldOnly(fate.delay));
  return accepted(fate, action === 'accept_overdue');
}

function accepted(fate: MessageFate, overdue: boolean): MessageFate {
  return { ...fate, acceptedAt: fate.clock, overdue, unanswered: false, stored: false };
}

function delivered(fate: MessageFate): MessageFate {
  if (!isWaiting(fate) || fate.acceptedAt === null) return fate;
  return {
    ...fate,
    status: 'delivered',
    deliveredAt: fate.acceptedAt,
    delay: fate.overdue ? 'held' : null,
  };
}

function deferred(fate: MessageFate): MessageFate {
  if (fate.status !== 'queued' || fate.handed || fate.urgency !== 'now') return fate;
  return fate.stop === 'user' ? missed(fate) : { ...fate, delay: 'next_turn' };
}

function userStop(fate: MessageFate): MessageFate {
  if (fate.runEnded) return fate;
  const stopped: MessageFate = { ...fate, stop: 'user' };
  const unsent = fate.status === 'interrupting' || (fate.status === 'queued' && !fate.handed);
  return unsent ? missed(stopped) : stopped;
}

function sparkInterrupt(fate: MessageFate, forThis: boolean): MessageFate {
  if (fate.runEnded || fate.stop !== 'none') return fate;
  const interrupted: MessageFate = { ...fate, stop: 'spark' };
  const waiting = fate.status === 'queued' || fate.status === 'interrupting';
  if (!forThis || !waiting || fate.handed) return interrupted;
  return { ...interrupted, status: 'interrupting', delay: null };
}

export function settle(fate: MessageFate): MessageFate {
  const recorded = delivered(fate);
  const unknown = outcomeUnknown(recorded);
  const marker = unknown ? 'unanswered' : null;
  if (recorded.status === 'queued') {
    const lost = recorded.stop === 'user' || recorded.urgency === 'next' || unknown;
    return lost ? missed(recorded, marker) : { ...recorded, handed: false, delay: 'next_turn' };
  }
  const unread = recorded.status === 'delivered' && !recorded.read;
  if (unread && (recorded.stop !== 'none' || unknown)) return missed(recorded, marker);
  return recorded;
}

function runEnd(fate: MessageFate): MessageFate {
  if (fate.runEnded) return fate;
  if (!fate.lease) return delivered(fate);
  return { ...settle(fate), runEnded: true, unanswered: false, stored: false };
}

function crashRecovery(fate: MessageFate): MessageFate {
  if (fate.runEnded || fate.lease) return fate;
  const ended: MessageFate = { ...fate, runEnded: true, unanswered: false, stored: false };
  const unread = fate.status === 'delivered' && !fate.read;
  if (!unread && !isWaiting(fate)) return ended;
  return { ...ended, status: 'missed', delay: 'unanswered' };
}

export function stoppedLeftover(fate: MessageFate): MessageFate {
  if (fate.runEnded && isWaiting(fate)) return { ...fate, status: 'missed', delay: 'unanswered' };
  const leftover = fate.runEnded && fate.status === 'queued' && fate.delay !== 'next_turn';
  if (!leftover || fate.stop === 'none') return fate;
  return fate.stop === 'user' ? missed(fate) : { ...fate, handed: false, delay: 'next_turn' };
}

function leftoverDispatch(fate: MessageFate): MessageFate {
  const settled = stoppedLeftover(fate);
  const waiting = settled.status === 'queued' || settled.status === 'interrupting';
  if (!settled.runEnded || !waiting) return settled;
  return { ...settled, status: 'sent', handed: false, sentOnItsOwn: settled.sentOnItsOwn + 1 };
}

function askPass(fate: MessageFate): MessageFate {
  if (fate.kind !== 'ask' || fate.status !== 'missed' || fate.askEnded) return fate;
  if (fate.delay === 'unanswered') return { ...fate, askEnded: true };
  return { ...fate, askEnded: true, askRequeued: fate.askRequeued + 1 };
}

function handOver(fate: MessageFate, event: FateEvent): MessageFate {
  switch (event.type) {
    case 'claimed':
      return claimed(fate);
    case 'answered':
      return answered(fate, event.outcome);
    case 'no_answer_in_time':
      return isOpen(fate) ? { ...fate, unanswered: true, delay: 'unanswered' } : fate;
    case 'stored':
      return isOpen(fate) ? { ...fate, stored: true } : fate;
    case 'prompt_sent':
      return isOpen(fate) && fate.stored ? accepted(fate, false) : fate;
    case 'prompt_failed':
      return !fate.runEnded && (isWaiting(fate) || fate.status === 'delivered')
        ? { ...fate, promptFailed: true }
        : fate;
    case 'delivery_written':
      return event.ok ? delivered(fate) : fate;
    case 'step_observed': {
      const seen = fate.acceptedAt !== null && fate.stop === 'none' && !fate.runEnded;
      return seen ? { ...fate, read: true } : fate;
    }
    case 'deferred':
      return deferred(fate);
    default:
      return fate;
  }
}

function turnEnd(fate: MessageFate, event: FateEvent): MessageFate {
  switch (event.type) {
    case 'user_stop':
      return userStop(fate);
    case 'spark_interrupt':
      return sparkInterrupt(fate, event.forThis);
    case 'run_end':
      return runEnd(fate);
    case 'lease_lost':
      return fate.runEnded ? fate : { ...fate, lease: false };
    case 'crash_recovery':
      return crashRecovery(fate);
    case 'recovery_cut_short':
      return fate.runEnded || fate.lease ? fate : { ...fate, runEnded: true };
    case 'leftover_dispatch':
      return leftoverDispatch(fate);
    case 'ask_pass':
      return askPass(fate);
    case 'user_resend':
      return fate.status === 'missed' && fate.kind === 'user'
        ? { ...fate, status: 'sent', resent: fate.resent + 1 }
        : fate;
    default:
      return fate;
  }
}

export function step(fate: MessageFate, event: FateEvent): MessageFate {
  const now: MessageFate = { ...fate, clock: fate.clock + 1 };
  return turnEnd(handOver(now, event), event);
}
