import {
  MEMBER_MESSAGE_ACTIVITY,
  type ChatAsk,
  type MemberMessage,
} from '@spark-outpost/contracts';
import { newId } from '../persistence/ids.ts';
import type { Lease } from '../persistence/jobs.ts';
import { shotAnchor } from '../persistence/browser-screenshots.ts';
import type { RunInbox, ShotAnchor } from '../run-store/run-inbox.ts';
import type {
  ProviderMessage,
  SteerOutcome,
  SteerReceipt,
  SteerRequests,
  TurnInbox,
} from '../providers/provider.ts';
import {
  INBOX_HOLD_CEILING_MS,
  TURN_END_GRACE_MS,
  STEER_ANSWER_TIMEOUT_MS,
  STEER_NOTICE_MS,
} from '../providers/steer-limits.ts';
import { steeredAsks, type RecordObservation } from '../threads/steered-ask.ts';
import type { Append } from './agent-turn.ts';
import { deliveryRecords, type Acceptance } from './delivery-records.ts';
import { pollInbox } from './inbox-poll.ts';
import { deferrals } from './late-inbox.ts';
import { answerAction, outcomeUnknown } from './message-fate.ts';
import { runEvents } from './run-events.ts';
import { createTurnEnd } from './turn-end.ts';

export const MESSAGE_HEADING = '## Message from the user';
export const NOTE_HEADING = '## Note from Spark';

export interface MemberInbox extends SteerRequests, TurnInbox {
  cannotSteer(): void;
  note(text: string): Promise<boolean>;
  dispose(stopped?: boolean): Promise<void>;
}

interface InboxOptions {
  conversationId: string;
  runId: string;
  topRunId: string;
  provider?: string;
  lease?: Lease;
  pollMs: number;
  answerWaitMs?: number;
  steerTimeoutMs?: number;
  steerNoticeMs?: number;
  holdCeilingMs?: number;
  append: Append;
  replySoFar?: () => { shown: string; held: number };
  observed?: RecordObservation;
  onSteerWait?: (waiting: number) => void;
}

const ANSWER_WAIT_MS = 5_000;

type Sender = (text: ProviderMessage, receipt?: SteerReceipt) => Promise<SteerOutcome>;

interface Handing {
  kept: boolean;
  late?: boolean;
  receipt: SteerReceipt;
}

const ACT_ON_MESSAGE =
  'The user sent this to you directly while you work. Act on it first, then finish what you were doing and reply with both.';
const CLAUDE_ACT_ON_MESSAGE =
  'The user sent this to you directly. Act on it first. If you are still in the middle of something, finish that as well and reply with both. If you had already given your answer, reply to this message only and do not repeat the earlier answer.';

export function messagePrompt(
  messages: readonly Pick<MemberMessage, 'body'>[],
  provider?: string,
): string {
  const bodies = messages.map((message) => message.body.trim());
  const shown = bodies.length === 1 ? bodies[0]! : bodies.map((body) => `- ${body}`).join('\n');
  return `${MESSAGE_HEADING}\n${shown}\n\n${provider === 'claude' ? CLAUDE_ACT_ON_MESSAGE : ACT_ON_MESSAGE}`;
}

const idsOf = (messages: readonly MemberMessage[]) => messages.map((message) => message.id);

export function openMemberInbox(inbox: RunInbox, options: InboxOptions): MemberInbox {
  const { conversationId, runId, topRunId, append } = options;
  const steerTimeoutMs = options.steerTimeoutMs ?? STEER_ANSWER_TIMEOUT_MS;
  const steerNoticeMs = options.steerNoticeMs ?? STEER_NOTICE_MS;
  const holdCeilingMs = options.holdCeilingMs ?? INBOX_HOLD_CEILING_MS;
  const anchor = () => {
    const reply = options.replySoFar?.();
    return reply ? shotAnchor(reply.shown, reply.held) : null;
  };
  let send: Sender | null = null;
  let unsteerable = false;
  const leadsTurn = runId === topRunId;
  let done = false;
  let stopping = false;
  let closed = false;
  let leave: () => void = () => undefined;
  const left = new Promise<'left'>((resolve) => {
    leave = () => resolve('left');
  });
  let close: () => void = () => undefined;
  const closing = new Promise<'closing'>((resolve) => {
    close = () => resolve('closing');
  });
  const turnEnd = createTurnEnd();
  const unanswered = new Set<string>();
  const doubted = new Set<string>();
  const refusedLate = new Set<string>();
  const silent = new Set<string>();
  const heldSince = new Map<string, number>();
  const heldLong = new Set<string>();
  const heldNoted = new Set<string>();
  const handedBack = new Set<string>();
  const refusedInPark = new Map<string, string | null>();
  const offeredInPark = new Map<string, string | null>();
  const parkNow = () => inbox.backgroundPark(topRunId).catch(() => null);
  const asks = steeredAsks(inbox, topRunId, options.observed);
  const fromChats = new Map<string, ChatAsk>();
  const asksAmong = (messages: readonly MemberMessage[]) =>
    messages.flatMap((message) => fromChats.get(message.id) ?? []);
  const handedOver = new Set<string>();
  const openAnswers = new Set<Promise<void>>();
  const settlingLate = new Set<Promise<void>>();
  const stored = new Set<string>();
  const deferral = deferrals(inbox, topRunId, append);
  const announceIds = (ids: readonly string[], status: string) =>
    append(runEvents.activity(newId(), MEMBER_MESSAGE_ACTIVITY, { ids, status }), {
      bestEffort: true,
    });
  const noted = (write: Promise<unknown>) =>
    write.catch((error: unknown) =>
      console.error(`Run ${runId}: could not note where a message is`, error),
    );
  const noting = new Set<Promise<unknown>>();
  const aside = (write: Promise<unknown>) => {
    const written: Promise<unknown> = noted(write).finally(() => noting.delete(written));
    noting.add(written);
    return written;
  };
  const announce = (messages: readonly MemberMessage[], status: string) =>
    announceIds(idsOf(messages), status);
  const answeredBy = (messages: readonly MemberMessage[]) => {
    const wereSilent = messages.filter((message) => silent.delete(message.id)).length > 0;
    for (const message of messages) unanswered.delete(message.id);
    if (wereSilent) options.onSteerWait?.(silent.size);
  };
  const wentSilent = (messages: readonly MemberMessage[]) => {
    for (const message of messages) silent.add(message.id);
    options.onSteerWait?.(silent.size);
  };
  const interrupt = async (messages: readonly MemberMessage[]) => {
    if (done) return;
    const over = await turnEnd.within(TURN_END_GRACE_MS);
    if (stopping) return leaveForStop(messages);
    if (over || done) return putBack(messages);
    if (!(await inbox.interruptFor(idsOf(messages), topRunId))) return leaveForStop(messages);
    await announce(messages, 'interrupting');
  };
  const missed = async (messages: readonly MemberMessage[]) => {
    await inbox.setMessageStatus(idsOf(messages), 'missed');
    await announce(messages, 'missed').catch(() => undefined);
  };
  const queueForLater = async (messages: readonly MemberMessage[]) => {
    const fromThreads = messages.filter((message) => fromChats.has(message.id));
    for (const message of messages) handedBack.add(message.id);
    try {
      await inbox.requeueMessages(
        conversationId,
        messages.map((message) => ({ message, fromChat: fromChats.has(message.id) })),
      );
    } catch {
      for (const message of fromThreads) handedBack.delete(message.id);
      await missed(messages);
      return;
    }
    for (const message of fromThreads) {
      handedBack.delete(message.id);
      refusedInPark.set(message.id, offeredInPark.get(message.id) ?? null);
    }
    await announce(messages, 'queued');
  };
  const refusedInThisPark = async (): Promise<string[]> => {
    if (refusedInPark.size === 0) return [];
    const park = await parkNow();
    return [...refusedInPark]
      .filter(([, refusedIn]) => park === null || refusedIn === park)
      .map(([id]) => id);
  };
  const putBack = (messages: readonly MemberMessage[]) =>
    inbox.setMessageStatus(idsOf(messages), 'queued');
  const leaveForStop = (messages: readonly MemberMessage[]) => {
    for (const message of messages) stored.add(message.id);
  };
  const sendUnsteered = async (messages: readonly MemberMessage[]) => {
    if (!leadsTurn) {
      await putBack(messages);
      await deferral.defer();
      return;
    }
    if (stopping) return leaveForStop(messages);
    const waits = (message: MemberMessage) =>
      handedOver.has(message.id) || fromChats.has(message.id);
    const queued = messages.filter(waits);
    const sentNow = messages.filter((message) => !waits(message));
    if (queued.length > 0) await queueForLater(queued);
    if (sentNow.length === 0) return;
    const onlyWaiting =
      sentNow.some((message) => message.attachmentIds?.length) ||
      (await inbox.childRunsWaiting(topRunId)) > 0;
    if (stopping) return leaveForStop(sentNow);
    await (onlyWaiting ? queueForLater(sentNow) : interrupt(sentNow));
  };
  const refused = async (messages: readonly MemberMessage[]) => {
    const urgent = messages.filter((message) => message.urgency === 'now');
    await putBack(messages.filter((message) => message.urgency !== 'now'));
    if (urgent.length > 0) await sendUnsteered(urgent);
  };
  const tellDelivered = async (delivered: readonly MemberMessage[]) => {
    if (delivered.length === 0) return;
    await asks.delivered(asksAmong(delivered));
    await announce(delivered, 'delivered');
  };
  const markDelivered = async ({ messages, anchor, overdue, at }: Acceptance) => {
    asks.read(asksAmong(messages));
    const delay = overdue ? 'held' : null;
    const delivered = await inbox.deliverMessages(idsOf(messages), runId, anchor, delay, at);
    if (overdue && delivered.length > 0) {
      console.warn(
        `Run ${runId}: ${delivered.length} held message(s) passed the hold ceiling and went to the agent as a follow-up prompt.`,
      );
    }
    return delivered;
  };
  const records = deliveryRecords({ runId, deliver: markDelivered, tell: tellDelivered });
  const receiptFor = (messages: readonly MemberMessage[]): Handing => {
    const handing: Handing = {
      kept: false,
      receipt: {
        fromChat: messages.every((message) => fromChats.has(message.id)),
        stored(late) {
          handing.kept = true;
          handing.late = late;
          for (const message of messages) stored.add(message.id);
        },
        prompted() {
          if (done || !handing.kept) return false;
          handing.kept = false;
          for (const message of messages) stored.delete(message.id);
          void records.accepted(messages, anchor(), handing.late === true);
          return true;
        },
        promptFailed() {
          for (const message of messages) doubted.add(message.id);
        },
      },
    };
    return handing;
  };
  const heldBack = async (messages: readonly MemberMessage[]) => {
    await putBack(messages);
    const now = Date.now();
    for (const message of messages) if (!heldSince.has(message.id)) heldSince.set(message.id, now);
    const fresh = messages.filter((message) => !heldNoted.has(message.id));
    const long = messages.filter(
      (message) =>
        !heldLong.has(message.id) && now - (heldSince.get(message.id) ?? now) >= holdCeilingMs,
    );
    for (const message of long) heldLong.add(message.id);
    if (long.length > 0) {
      console.warn(
        `Run ${runId}: ${long.length} message(s) have been held back for over ${holdCeilingMs} ms and are still not with the agent.`,
      );
    }
    if (fresh.length === 0) return;
    await inbox.noteMessageDelay(idsOf(fresh), 'held');
    await announce(fresh, 'held');
    for (const message of fresh) heldNoted.add(message.id);
  };
  const isStored = (message: MemberMessage) => stored.has(message.id);
  const settle = async (
    messages: readonly MemberMessage[],
    outcome: SteerOutcome,
    at: ShotAnchor | null,
  ) => {
    const action = answerAction(outcome, 'running', messages.some(isStored));
    if (action === 'hold')
      await (asksAmong(messages).length > 0 ? queueForLater : heldBack)(messages);
    else if (action === 'refuse') await refused(messages);
    else if (action !== 'ignore') await records.accepted(messages, at, action === 'accept_overdue');
  };
  const settleLate = async (
    messages: readonly MemberMessage[],
    outcome: SteerOutcome,
    at: ShotAnchor | null,
  ) => {
    const open = messages.filter((message) => unanswered.has(message.id));
    if (closed || stopping || open.length === 0) return;
    answeredBy(open);
    if (!done) return settle(open, outcome, at);
    const action = answerAction(outcome, 'closing', open.some(isStored));
    if (action === 'refuse') for (const message of open) refusedLate.add(message.id);
    else if (action !== 'ignore') await records.accepted(open, at, action === 'accept_overdue');
  };
  const awaitLate = (
    messages: readonly MemberMessage[],
    answered: Promise<SteerOutcome>,
    at: ShotAnchor | null,
  ) => {
    const answer: Promise<void> = answered
      .then((late) => {
        const settling: Promise<void> = settleLate(messages, late, at)
          .catch((error: unknown) =>
            console.error('Could not record a late steering answer', error),
          )
          .finally(() => settlingLate.delete(settling));
        settlingLate.add(settling);
      })
      .finally(() => openAnswers.delete(answer));
    openAnswers.add(answer);
  };
  const answerWithin = async (answered: Promise<SteerOutcome>, ms: number) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const passed = new Promise<'unanswered'>((resolve) => {
      timer = setTimeout(() => resolve('unanswered'), ms);
    });
    const first = await Promise.race([answered, passed, closing]);
    clearTimeout(timer);
    return first;
  };
  const handOver = async (
    messages: readonly MemberMessage[],
    message: ProviderMessage,
    sender: Sender,
  ) => {
    const at = anchor();
    for (const message of messages) unanswered.add(message.id);
    const answered = sender(message, receiptFor(messages).receipt).catch((): SteerOutcome => false);
    const deadline = Date.now() + steerTimeoutMs;
    let told: Promise<unknown> = Promise.resolve();
    let first = await answerWithin(answered, Math.min(steerNoticeMs, steerTimeoutMs));
    if (first === 'unanswered' && steerNoticeMs < steerTimeoutMs) {
      told = aside(announce(messages, 'handed'));
      first = await answerWithin(answered, Math.max(0, deadline - Date.now()));
    }
    if (first === 'closing') {
      if (!stopping) awaitLate(messages, answered, at);
      return;
    }
    if (first === 'unanswered') {
      console.warn(
        `Run ${runId}: the agent has not answered a steering request for ${messages.length} message(s) in ${steerTimeoutMs} ms. Later messages go ahead.`,
      );
      wentSilent(messages);
      const notes = aside(
        told
          .then(() => noted(inbox.noteMessageDelay(idsOf(messages), 'unanswered')))
          .then(() => announce(messages, 'unanswered')),
      );
      awaitLate(
        messages,
        notes.then(() => answered),
        at,
      );
      return;
    }
    answeredBy(messages);
    await settle(messages, first, at);
  };
  const prompt = async (messages: readonly MemberMessage[]): Promise<ProviderMessage | null> => {
    const own = messages.filter((message) => !fromChats.has(message.id));
    const ids = messages.flatMap((message) => message.attachmentIds ?? []);
    try {
      const steered = await Promise.all(asksAmong(messages).map((ask) => asks.prompt(ask)));
      const text = [
        ...(own.length > 0 ? [messagePrompt(own, options.provider)] : []),
        ...steered,
      ].join('\n\n');
      return ids.length
        ? { text, attachments: await inbox.messageAttachments(conversationId, ids) }
        : text;
    } catch {
      await missed(messages);
      return null;
    }
  };
  const claim = async (urgentOnly: boolean) => {
    const claimed = await inbox.claimMessages(runId, topRunId, urgentOnly, options.lease);
    if (claimed.length === 0) return claimed;
    try {
      for (const [id, ask] of await asks.among(claimed)) fromChats.set(id, ask);
      return claimed;
    } catch {
      await putBack(claimed);
      return [];
    }
  };
  const handQueue = async () => {
    if (runId !== topRunId || !send) return;
    const moved = await inbox.handQueueToTurn(conversationId, topRunId, [
      ...handedBack,
      ...(await refusedInThisPark()),
    ]);
    for (const id of moved) {
      refusedInPark.delete(id);
      handedBack.add(id);
      handedOver.add(id);
    }
  };
  const pollUnattached = async () => {
    if (!unsteerable) return;
    if (leadsTurn) await refused(await claim(true));
    else await deferral.defer();
  };
  const poll = async () => {
    if (done || turnEnd.reached()) return;
    await handQueue().catch(() => undefined);
    const sender = send;
    if (sender === null) return pollUnattached();
    const claimed = await claim(false);
    const typed = claimed.filter((message) => !fromChats.has(message.id));
    const fromOtherChats = claimed.filter((message) => fromChats.has(message.id));
    for (const batch of [typed, fromOtherChats]) {
      if (batch.length === 0) continue;
      const park = batch === fromOtherChats ? await parkNow() : null;
      for (const ask of batch === fromOtherChats ? batch : []) offeredInPark.set(ask.id, park);
      const message = await prompt(batch);
      if (message !== null) await handOver(batch, message, sender);
    }
  };
  const inboxPoll = pollInbox([runId, topRunId], options.pollMs, poll);
  return {
    cannotSteer() {
      unsteerable = true;
    },
    attach(sender) {
      send = sender;
      inboxPoll.wake();
      return () => {
        send = null;
      };
    },
    async note(text) {
      const sender = send;
      if (done || sender === null) return false;
      const answered = sender(text).catch((): SteerOutcome => false);
      const first = await answerWithin(answered, steerTimeoutMs);
      return first === true || first === 'overdue';
    },
    ended: turnEnd.reach,
    async take() {
      if (done) return null;
      const claimed = await claim(false);
      if (claimed.length === 0) return null;
      const message = await prompt(claimed);
      if (message === null) return null;
      const { receipt } = receiptFor(claimed);
      receipt.stored(false);
      return { message, receipt };
    },
    async dispose(stopped = false) {
      done = true;
      inboxPoll.stop();
      stopping = stopped;
      close();
      await inboxPoll.settled();
      await Promise.all(noting);
      if (stopped) leave();
      const giveUp = setTimeout(leave, options.answerWaitMs ?? ANSWER_WAIT_MS);
      await Promise.race([Promise.all(openAnswers), left]);
      while (settlingLate.size > 0) await Promise.all(settlingLate);
      closed = true;
      clearTimeout(giveUp);
      await records.settled();
      await noted(deferral.announce());
      const handed = [...new Set([...unanswered, ...stored, ...refusedLate])];
      const unknown = [...new Set([...handed, ...doubted])].filter((id) =>
        outcomeUnknown({
          unanswered: unanswered.has(id),
          stored: stored.has(id),
          promptFailed: doubted.has(id),
        }),
      );
      unanswered.clear();
      silent.clear();
      stored.clear();
      await inbox.settleAtRunEnd(runId, {
        stopped,
        topRunId,
        unknown,
        handed,
        accepted: records.unrecorded(),
        ...(options.lease ? { lease: options.lease } : {}),
      });
    },
  };
}
