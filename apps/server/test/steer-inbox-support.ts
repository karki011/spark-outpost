import { randomUUID } from 'node:crypto';
import { EventType, MEMBER_MESSAGE_ACTIVITY, type RunEvent } from '@spark-outpost/contracts';
import { claimNextJob } from '../src/persistence/jobs.ts';
import { appendRunEvent } from '../src/persistence/run-events.ts';
import type { ProviderMessage, SteerOutcome } from '../src/providers/provider.ts';
import type { RunInbox } from '../src/run-store/run-inbox.ts';
import { openMemberInbox, type MemberInbox } from '../src/workflow/member-inbox.ts';
import { sendNow } from '../src/workflow/queue-drain.ts';
import { runEvents } from '../src/workflow/run-events.ts';
import { startChat, type TestDb } from './support.ts';

export const steerTarget = async () => ({ provider: 'fake' });

export interface SteeredChat {
  conversationId: string;
  runId: string;
}

export async function steeredTurn(t: TestDb): Promise<SteeredChat> {
  const chat = await startChat(t, 'Work');
  const lease = (await claimNextJob(t.db, 30))!;
  await appendRunEvent(t.db, lease, runEvents.started({ runId: chat.runId, threadId: 'chat' }), {
    transition: { status: 'running' },
  });
  return chat;
}

export async function steerSent(t: TestDb, conversationId: string, content = 'Do it') {
  const id = randomUUID();
  await sendNow(t.db, conversationId, { id, content }, steerTarget);
  return id;
}

export interface Limits {
  steerTimeoutMs?: number;
  steerNoticeMs?: number;
  holdCeilingMs?: number;
  answerWaitMs?: number;
  failAnnouncing?: string;
  announcingTakesMs?: number;
}

export interface WatchedInbox {
  inbox: MemberInbox;
  announced: string[];
}

export function watchedInbox(
  opened: MemberInbox[],
  chat: SteeredChat,
  options: Limits,
  store: RunInbox,
): WatchedInbox {
  const announced: string[] = [];
  const { failAnnouncing, announcingTakesMs, ...limits } = options;
  const inbox = openMemberInbox(store, {
    conversationId: chat.conversationId,
    runId: chat.runId,
    topRunId: chat.runId,
    pollMs: 10,
    answerWaitMs: 30,
    ...limits,
    append: async (event: RunEvent) => {
      if (event.type !== EventType.ACTIVITY_SNAPSHOT) return null;
      if (event.activityType !== MEMBER_MESSAGE_ACTIVITY) return null;
      if (event.content.status === failAnnouncing) throw new Error('The write failed.');
      if (announcingTakesMs) await new Promise((resolve) => setTimeout(resolve, announcingTakesMs));
      announced.push(String(event.content.status));
      return null;
    },
  });
  opened.push(inbox);
  return { inbox, announced };
}

export interface Request {
  message: ProviderMessage;
  answer(outcome: SteerOutcome): void;
}

export function recordingSender(inbox: MemberInbox): Request[] {
  const requests: Request[] = [];
  inbox.attach(
    (message) =>
      new Promise<SteerOutcome>((answer) => {
        requests.push({ message, answer });
      }),
  );
  return requests;
}
