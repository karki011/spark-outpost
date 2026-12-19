import type { ChatAsk, MemberMessage } from '@spark-outpost/contracts';
import type { Observation } from '../persistence/observations.ts';
import type { RunInbox } from '../run-store/run-inbox.ts';

export const STEERED_ASK_OBSERVATION: Observation = {
  source: 'private_data',
  label: 'private work data (message from another chat)',
};

export type RecordObservation = (observation: Observation) => void;

export interface SteeredAsks {
  among(messages: readonly MemberMessage[]): Promise<ReadonlyMap<string, ChatAsk>>;
  prompt(ask: ChatAsk): Promise<string>;
  read(asks: readonly ChatAsk[]): void;
  delivered(asks: readonly ChatAsk[]): Promise<void>;
}

export function steeredAsks(
  inbox: Pick<RunInbox, 'chatAsksAmong' | 'chatAskPrompt' | 'markAskSteered'>,
  topRunId: string,
  record?: RecordObservation,
): SteeredAsks {
  return {
    among: (messages) => inbox.chatAsksAmong(messages.map((message) => message.id)),
    prompt: (ask) => inbox.chatAskPrompt(ask),
    read(asks) {
      if (asks.length > 0) record?.(STEERED_ASK_OBSERVATION);
    },
    async delivered(asks) {
      if (asks.length === 0) return;
      for (const ask of asks) await inbox.markAskSteered(ask.id, topRunId);
    },
  };
}
