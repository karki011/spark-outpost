import {
  MEMBER_MESSAGE_ACTIVITY,
  type ChatAsk,
  type MemberMessage,
} from '@spark-outpost/contracts';
import { newId } from '../persistence/ids.ts';
import { shotAnchor } from '../persistence/browser-screenshots.ts';
import type { RunInbox } from '../run-store/run-inbox.ts';
import type {
  ProviderMessage,
  SteerOutcome,
  SteerRequests,
  TurnInbox,
} from '../providers/provider.ts';
import { steeredAsks, type RecordObservation } from '../sub-chats/steered-ask.ts';
import type { Append } from './agent-turn.ts';
import { runEvents } from './run-events.ts';

export const MESSAGE_HEADING = '## Message from the user';

export interface MemberInbox extends SteerRequests, TurnInbox {
  cannotSteer(): void;
  dispose(stopped?: boolean): Promise<void>;
}

interface InboxOptions {
  conversationId: string;
  runId: string;
  topRunId: string;
  pollMs: number;
  answerWaitMs?: number;
  append: Append;
  replySoFar?: () => { shown: string; held: number };
  observed?: RecordObservation;
}

const ANSWER_WAIT_MS = 5_000;

export function messagePrompt(messages: readonly Pick<MemberMessage, 'body'>[]): string {
  const bodies = messages.map((message) => message.body.trim());
  const shown = bodies.length === 1 ? bodies[0]! : bodies.map((body) => `- ${body}`).join('\n');
  return `${MESSAGE_HEADING}\n${shown}\n\nThe user sent this to you directly while you work. Act on it first, then finish what you were doing and reply with both.`;
}

export function openMemberInbox(inbox: RunInbox, options: InboxOptions): MemberInbox {
  const { conversationId, runId, topRunId, append } = options;
  const anchor = () => {
    const reply = options.replySoFar?.();
    return reply ? shotAnchor(reply.shown, reply.held) : null;
  };
  let send: ((text: ProviderMessage) => Promise<SteerOutcome>) | null = null;
  let unsteerable = false;
  const leadsTurn = runId === topRunId;
  let polling: Promise<void> | null = null;
  let inFlight: string[] = [];
  let done = false;
  let leave: () => void = () => undefined;
  const left = new Promise<'left'>((resolve) => {
    leave = () => resolve('left');
  });
  const handedBack = new Set<string>();
  const asks = steeredAsks(inbox, topRunId, options.observed);
  const fromChats = new Map<string, ChatAsk>();
  const asksAmong = (messages: readonly MemberMessage[]) =>
    messages.flatMap((message) => fromChats.get(message.id) ?? []);
  const handedOver = new Set<string>();
  const announce = (messages: readonly MemberMessage[], status: string) =>
    append(
      runEvents.activity(newId(), MEMBER_MESSAGE_ACTIVITY, {
        ids: messages.map((message) => message.id),
        status,
      }),
    );
  const interrupt = async (messages: readonly MemberMessage[]) => {
    await inbox.setMessageStatus(
      messages.map((message) => message.id),
      'interrupting',
    );
    await announce(messages, 'interrupting');
    await inbox.requestStop(topRunId);
  };
  const missed = async (messages: readonly MemberMessage[]) => {
    await inbox.setMessageStatus(
      messages.map((message) => message.id),
      'missed',
    );
    await announce(messages, 'missed').catch(() => undefined);
  };
  const queueForLater = async (messages: readonly MemberMessage[]) => {
    for (const message of messages) handedBack.add(message.id);
    try {
      await inbox.requeueMessages(
        conversationId,
        messages.map((message) => ({ message, fromChat: fromChats.has(message.id) })),
      );
    } catch {
      await missed(messages);
      return;
    }
    await announce(messages, 'queued');
  };
  const putBack = async (messages: readonly MemberMessage[]) => {
    await inbox.setMessageStatus(
      messages.map((message) => message.id),
      'queued',
    );
  };
  const sendUnsteered = async (messages: readonly MemberMessage[]) => {
    if (!leadsTurn) {
      await putBack(messages);
      return;
    }
    const waits = (message: MemberMessage) =>
      handedOver.has(message.id) || fromChats.has(message.id);
    const queued = messages.filter(waits);
    const sentNow = messages.filter((message) => !waits(message));
    if (queued.length > 0) await queueForLater(queued);
    if (sentNow.length === 0) return;
    const onlyWaiting =
      sentNow.some((message) => message.attachmentIds?.length) ||
      (await inbox.childRunsWaiting(topRunId)) > 0;
    await (onlyWaiting ? queueForLater(sentNow) : interrupt(sentNow));
  };
  const prompt = async (messages: readonly MemberMessage[]): Promise<ProviderMessage | null> => {
    const own = messages.filter((message) => !fromChats.has(message.id));
    const ids = messages.flatMap((message) => message.attachmentIds ?? []);
    try {
      const steered = await Promise.all(asksAmong(messages).map((ask) => asks.prompt(ask)));
      const text = [...(own.length > 0 ? [messagePrompt(own)] : []), ...steered].join('\n\n');
      return ids.length
        ? { text, attachments: await inbox.messageAttachments(conversationId, ids) }
        : text;
    } catch {
      await missed(messages);
      return null;
    }
  };
  const claim = async (urgentOnly: boolean) => {
    const claimed = await inbox.claimMessages(runId, topRunId, urgentOnly, anchor());
    if (claimed.length === 0) return claimed;
    try {
      for (const [id, ask] of await asks.among(claimed)) fromChats.set(id, ask);
      return claimed;
    } catch {
      await inbox.setMessageStatus(
        claimed.map((item) => item.id),
        'queued',
      );
      return [];
    }
  };
  const handQueue = async () => {
    if (runId !== topRunId || !send) return;
    const moved = await inbox.handQueueToTurn(conversationId, topRunId, [...handedBack]);
    for (const id of moved) {
      handedBack.add(id);
      handedOver.add(id);
    }
  };
  const poll = async () => {
    if (done) return;
    await handQueue().catch(() => undefined);
    if (send === null && !(leadsTurn && unsteerable)) return;
    const claimed = await claim(send === null);
    if (claimed.length === 0) return;
    if (send) {
      const message = await prompt(claimed);
      if (message === null) return;
      inFlight = claimed.map((item) => item.id);
      const outcome = await Promise.race([send(message), left]);
      if (outcome === 'left') return;
      inFlight = [];
      if (outcome === 'later') {
        await inbox.setMessageStatus(
          claimed.map((item) => item.id),
          'queued',
        );
        return;
      }
      if (outcome) {
        await asks.delivered(asksAmong(claimed));
        await announce(claimed, 'delivered');
        return;
      }
    }
    const urgent = claimed.filter((message) => message.urgency === 'now');
    const later = claimed.filter((message) => message.urgency !== 'now');
    await inbox.setMessageStatus(
      later.map((message) => message.id),
      'queued',
    );
    if (urgent.length > 0) await sendUnsteered(urgent);
  };
  const timer = setInterval(() => {
    polling ??= poll()
      .catch(() => undefined)
      .finally(() => {
        polling = null;
      });
  }, options.pollMs);
  return {
    cannotSteer() {
      unsteerable = true;
    },
    attach(sender) {
      send = sender;
      return () => {
        send = null;
      };
    },
    async take() {
      if (done) return null;
      const claimed = await claim(false);
      if (claimed.length === 0) return null;
      const message = await prompt(claimed);
      if (message === null) return null;
      await asks.delivered(asksAmong(claimed)).catch(() => undefined);
      await announce(claimed, 'delivered').catch(() => undefined);
      return message;
    },
    async dispose(stopped = false) {
      done = true;
      clearInterval(timer);
      if (stopped) leave();
      let gaveUp = false;
      const giveUp = setTimeout(() => {
        gaveUp = true;
        leave();
      }, options.answerWaitMs ?? ANSWER_WAIT_MS);
      await polling;
      clearTimeout(giveUp);
      if (stopped) await inbox.markUnreadOnStop(runId);
      else if (gaveUp && inFlight.length > 0) await inbox.setMessageStatus(inFlight, 'missed');
      await inbox.markMissedMessages(runId);
    },
  };
}
