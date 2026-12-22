import {
  isTerminalRunStatus,
  type ConversationDetail,
  type AnnotationInput,
  type ChatAsk,
  type MemberMessage,
  type Run,
} from '@spark-outpost/contracts';
import { providerName, runAgentName } from '../provider-name.ts';
import { runSparks, sentenceStart, sparkReader } from '../queue/spark-wait.ts';
import type { SteerMark, TurnRowPart } from '../rows/turn-rows.ts';
import { turnRunIds } from '../turn-props.ts';
import { activeRun } from '../turns.ts';

export type SteerTone = 'wait' | 'ok' | 'miss' | 'stopped';

export interface SteerSeen {
  taken: boolean;
  answered: boolean;
  shown: boolean;
}

const ASSUMED_SEEN: SteerSeen = { taken: true, answered: true, shown: true };

interface StateFacts {
  live: boolean;
  name: string;
  stopped: boolean;
  seen: SteerSeen;
}

type Reader = Pick<StateFacts, 'name' | 'seen'>;

const waiting = (text: string): SteerStatus => ({ text, tone: 'wait' });

function nextRead({ seen }: Reader): string {
  return seen.shown ? 'at its next step' : 'once it starts responding';
}

function queuedState(message: MemberMessage, reader: Reader): SteerStatus {
  const { name } = reader;
  if (message.delay === 'held') {
    return waiting(`Waiting · ${name} is busy with background work`);
  }
  if (message.handedAt) {
    return waiting(
      message.delay === 'unanswered'
        ? `Sent · ${name} hasn't picked it up yet`
        : `Sent · waiting for ${name} to pick it up`,
    );
  }
  if (message.delay === 'next_turn') {
    return waiting('Goes as your next message when this turn ends');
  }
  return waiting(`Sending · ${name} gets it ${nextRead(reader)}`);
}

function acceptedState(message: MemberMessage, reader: Reader): SteerStatus {
  const { name } = reader;
  if (message.delay === 'held') {
    return waiting(`Sent · ${name} reads it when its current work ends`);
  }
  return waiting(`Sent · ${name} reads it ${nextRead(reader)}`);
}

function deliveredState(message: MemberMessage, facts: StateFacts): SteerStatus {
  const { live, name, stopped, seen } = facts;
  if (live && !seen.taken) return acceptedState(message, facts);
  if (!live && stopped && !seen.answered) {
    return { text: `Stopped before ${name} answered this`, tone: 'stopped' };
  }
  const taken = { text: `${name} took this in`, tone: 'ok' as const };
  return message.deliveredAt ? { ...taken, at: message.deliveredAt } : taken;
}

function missedText(message: MemberMessage, { name, stopped }: StateFacts): string {
  if (message.delay === 'unanswered') return `Spark couldn't confirm ${name} got this`;
  if (stopped) return `Stopped before ${name} read this`;
  return `${name} finished before reading this`;
}

function messageState(message: MemberMessage, facts: StateFacts): SteerStatus {
  const { live, name } = facts;
  switch (message.status) {
    case 'queued':
      return live
        ? queuedState(message, facts)
        : { text: `${name} finished before reading this`, tone: 'miss' };
    case 'delivered':
      return deliveredState(message, facts);
    case 'interrupting':
      return { text: 'Stopping the turn to send this first', tone: 'wait' };
    case 'sent':
      return { text: 'Sent as your next message', tone: 'ok' };
    case 'missed':
      return { text: missedText(message, facts), tone: 'miss' };
    case 'continued':
      return { text: `${name} picked this up in a new turn`, tone: 'ok' };
  }
}

export interface SteerStatus {
  text: string;
  tone: SteerTone;
  at?: string;
}

const BECAME_MESSAGE = new Set<MemberMessage['status']>(['sent', 'continued']);
const UNREAD = new Set<MemberMessage['status']>(['queued', 'interrupting']);
const SEVERAL_READERS = 'The crew';

export function steerAnchor(messageId: string): string {
  return `steer-${messageId}`;
}

export function turnSteers(detail: ConversationDetail, runId: string): MemberMessage[] {
  const all = detail.memberMessages ?? [];
  if (all.length === 0) return [];
  const inTurn = new Set(turnRunIds(detail, runId));
  const sent = new Set(detail.messages.map((message) => message.id));
  return all.filter(
    (message) =>
      inTurn.has(message.runId) &&
      message.messageId === null &&
      !BECAME_MESSAGE.has(message.status) &&
      !sent.has(message.id),
  );
}

export function readBy(message: MemberMessage): string {
  return message.deliveredRunId ?? message.runId;
}

export function steersReadBy(messages: readonly MemberMessage[], runId: string): MemberMessage[] {
  return messages.filter((message) => readBy(message) === runId);
}

export function steersReadByNone(
  messages: readonly MemberMessage[],
  runIds: readonly string[],
): MemberMessage[] {
  return messages.filter((message) => !runIds.includes(readBy(message)));
}

const sentAt = (item: { createdAt: string }) => item.createdAt;

export function readAt(message: MemberMessage): string {
  return message.deliveredAt ?? message.createdAt;
}

export function steerSlots<Item extends { createdAt: string }>(
  blockTimes: readonly (string | null)[],
  messages: readonly Item[],
  placedAt: (item: Item) => string = sentAt,
): Map<number, Item[]> {
  const slots = new Map<number, Item[]>();
  for (const message of messages) {
    const at = Date.parse(placedAt(message));
    const slot = blockTimes.findLastIndex((time) => time !== null && Date.parse(time) <= at);
    slots.set(slot, [...(slots.get(slot) ?? []), message]);
  }
  return slots;
}

function waitingReaders(detail: ConversationDetail, run: Run): string[] {
  const crew = detail.orchestrations?.[run.id]?.crew ?? [];
  return crew
    .filter(
      (member) =>
        member.runId !== run.id && member.role !== 'spark' && !isTerminalRunStatus(member.status),
    )
    .map((member) => member.name);
}

function readerName(
  message: MemberMessage,
  detail: ConversationDetail,
  run: Run,
  crew: boolean,
): string {
  const readerId = message.deliveredRunId ?? message.runId;
  const member = detail.orchestrations?.[run.id]?.crew.find((entry) => entry.runId === readerId);
  if (member?.role === 'spark') return member.name;
  const undecided = readerId === run.id && message.urgency === 'now' && UNREAD.has(message.status);
  const sparks = undecided ? runSparks(detail, run.id) : [];
  if (sparks.length > 0) return sentenceStart(sparkReader(sparks));
  if (!crew) return member ? providerName(member.provider) : runAgentName(run);
  if (undecided) {
    const readers = waitingReaders(detail, run);
    if (readers.length === 1) return readers[0]!;
    if (readers.length > 1) return SEVERAL_READERS;
  }
  return member?.name ?? runAgentName(run);
}

function targetIsLive(message: MemberMessage, detail: ConversationDetail, run: Run): boolean {
  const member = detail.orchestrations?.[run.id]?.crew.find(
    (entry) => entry.runId === message.runId,
  );
  const target = detail.runs.find((candidate) => candidate.id === message.runId);
  const status = member?.status ?? target?.status;
  return status !== undefined && !isTerminalRunStatus(status);
}

export function steerStatus(
  message: MemberMessage,
  detail: ConversationDetail,
  run: Run,
  crew: boolean,
  seen: SteerSeen = ASSUMED_SEEN,
): SteerStatus {
  const live = targetIsLive(message, detail, run);
  if (message.urgency === 'now' && message.status === 'queued' && !live) {
    return { text: 'Sending this as your next message', tone: 'wait' };
  }
  const name = readerName(message, detail, run, crew);
  return messageState(message, { live, name, stopped: run.status === 'cancelled', seen });
}

export function canResend(message: MemberMessage): boolean {
  return message.status === 'missed' && message.messageId === null;
}

export function withSteer(
  detail: ConversationDetail,
  id: string,
  body: string,
  createdAt: string,
  attachmentIds: string[] = [],
  annotations: AnnotationInput[] = [],
): ConversationDetail {
  const running = activeRun(detail);
  const known = detail.memberMessages ?? [];
  if (!running || known.some((message) => message.id === id)) return detail;
  const steer: MemberMessage = {
    id,
    runId: running.id,
    body,
    urgency: 'now',
    status: 'queued',
    messageId: null,
    createdAt,
    deliveredAt: null,
    ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
    ...(annotations.length > 0
      ? {
          annotations: annotations.map((annotation) => ({
            ...annotation,
            note: annotation.note ?? '',
          })),
        }
      : {}),
  };
  return { ...detail, memberMessages: [...known, steer] };
}

export interface SteerGroupView {
  messages: MemberMessage[];
  status: SteerStatus;
}

const sameStatus = (left: SteerStatus, right: SteerStatus) =>
  left.text === right.text && left.tone === right.tone;

export function steerGroups(
  messages: readonly MemberMessage[],
  detail: ConversationDetail,
  run: Run,
  crew: boolean,
  seen?: SteerSeen,
): SteerGroupView[] {
  const groups: SteerGroupView[] = [];
  for (const message of messages) {
    const status = steerStatus(message, detail, run, crew, seen);
    const last = groups.at(-1);
    if (last && sameStatus(last.status, status)) {
      last.messages.push(message);
      last.status = status;
    } else {
      groups.push({ messages: [message], status });
    }
  }
  return groups;
}

const UNSEEN_TIME = Number.MAX_SAFE_INTEGER;

export function steerMarks(messages: readonly MemberMessage[]): SteerMark[] {
  return messages.map((message) => ({
    id: message.id,
    anchor:
      message.textOffset === null || message.textOffset === undefined
        ? null
        : {
            textOffset: message.textOffset,
            textBefore: message.textBefore ?? null,
            textHeld: message.textHeld ?? null,
          },
    time: message.deliveredAt ? Date.parse(message.deliveredAt) : UNSEEN_TIME,
  }));
}

export function askMarks(asks: readonly ChatAsk[]): SteerMark[] {
  return asks.map((ask) => {
    const steered = ask.steeredAt;
    const anchor =
      steered && steered.textOffset !== null
        ? {
            textOffset: steered.textOffset,
            textBefore: steered.textBefore,
            textHeld: steered.textHeld,
          }
        : null;
    return { id: ask.id, anchor, time: Date.parse(steered?.time ?? ask.createdAt) };
  });
}

export function seenAfter(
  parts: readonly TurnRowPart[],
  index: number,
  started = false,
): SteerSeen {
  const own = parts[index];
  const wrote = own?.kind === 'steers' && own.wroteAfter;
  const fromAgent = (part: TurnRowPart) => part.kind !== 'steers' && part.kind !== 'asks';
  const later = parts.slice(index + 1).filter(fromAgent);
  return {
    taken: wrote || later.length > 0,
    answered: wrote || later.some((part) => part.kind === 'text'),
    shown: started || wrote || parts.some(fromAgent),
  };
}
