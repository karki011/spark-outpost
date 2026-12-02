import type { ChatAsk, MemberMessage, MemberMessageStatus } from '@spark-outpost/contracts';
import type { ShotAnchor } from '../persistence/browser-screenshots.ts';
import type { TurnAttachment } from '../providers/provider.ts';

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
    anchor: ShotAnchor | null,
  ): Promise<MemberMessage[]>;
  setMessageStatus(ids: readonly string[], status: SettledStatus): Promise<void>;
  requeueMessages(conversationId: string, messages: readonly RequeuedMessage[]): Promise<void>;
  handQueueToTurn(
    conversationId: string,
    topRunId: string,
    skip: readonly string[],
  ): Promise<string[]>;
  childRunsWaiting(topRunId: string): Promise<number>;
  messageAttachments(conversationId: string, ids: readonly string[]): Promise<TurnAttachment[]>;
  chatAsksAmong(ids: readonly string[]): Promise<ReadonlyMap<string, ChatAsk>>;
  chatAskPrompt(ask: ChatAsk): Promise<string>;
  markAskSteered(askId: string, topRunId: string): Promise<void>;
  requestStop(runId: string): Promise<void>;
  markUnreadOnStop(runId: string): Promise<void>;
  markMissedMessages(runId: string): Promise<void>;
}
