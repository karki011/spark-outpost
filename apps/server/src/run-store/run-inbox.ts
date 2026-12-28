import type {
  ChatAsk,
  MemberMessage,
  MemberMessageDelay,
  MemberMessageStatus,
} from '@spark-outpost/contracts';
import type { ShotAnchor } from '../persistence/browser-screenshots.ts';
import type { Lease } from '../persistence/jobs.ts';
import type { LateMessages, RunEnd } from '../persistence/member-messages.ts';
import type { TurnAttachment } from '../providers/provider.ts';

export type { ShotAnchor };

export interface RequeuedMessage {
  message: MemberMessage;
  fromChat: boolean;
}

export type SettledStatus = Extract<MemberMessageStatus, 'queued' | 'interrupting' | 'missed'>;

export interface RunInbox {
  claimMessages(
    runId: string,
    topRunId: string,
    urgentOnly: boolean,
    lease?: Lease,
  ): Promise<MemberMessage[]>;
  deliverMessages(
    ids: readonly string[],
    runId: string,
    anchor: ShotAnchor | null,
    delay: Extract<MemberMessageDelay, 'held'> | null,
    acceptedAt: Date,
  ): Promise<MemberMessage[]>;
  noteMessageDelay(
    ids: readonly string[],
    delay: Extract<MemberMessageDelay, 'held' | 'unanswered'>,
  ): Promise<void>;
  deferToNextTurn(topRunId: string): Promise<LateMessages>;
  setMessageStatus(ids: readonly string[], status: SettledStatus): Promise<void>;
  requeueMessages(conversationId: string, messages: readonly RequeuedMessage[]): Promise<void>;
  handQueueToTurn(
    conversationId: string,
    topRunId: string,
    skip: readonly string[],
  ): Promise<string[]>;
  backgroundPark(topRunId: string): Promise<string | null>;
  childRunsWaiting(topRunId: string): Promise<number>;
  messageAttachments(conversationId: string, ids: readonly string[]): Promise<TurnAttachment[]>;
  chatAsksAmong(ids: readonly string[]): Promise<ReadonlyMap<string, ChatAsk>>;
  chatAskPrompt(ask: ChatAsk): Promise<string>;
  markAskSteered(askId: string, topRunId: string): Promise<void>;
  interruptFor(ids: readonly string[], topRunId: string): Promise<boolean>;
  requestStop(runId: string): Promise<void>;
  settleAtRunEnd(runId: string, end: RunEnd): Promise<void>;
}
