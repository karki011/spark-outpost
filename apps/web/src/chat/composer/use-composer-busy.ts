import type { BackgroundWait, ConversationDetail } from '@spark-outpost/contracts';
import { useQuery } from '@tanstack/react-query';
import { queryKeys, useApi } from '../../api/client.ts';
import { busyWait, type BusyFacts } from '../queue/busy-wording.ts';
import { goesOn } from '../queue/queue-model.ts';
import { sendNowStatus } from '../queue/send-choice.ts';
import { runSparks, sparkReader } from '../queue/spark-wait.ts';
import { activeRun } from '../turns.ts';

interface BusyInput {
  waitingOn: number;
  background: BackgroundWait | null;
  agent: string;
  notice: string | null;
}

export interface ComposerBusy {
  facts: BusyFacts;
  notice: string | null;
}

const NO_SPARKS: readonly string[] = [];

export function busyOf(detail: ConversationDetail | undefined, input: BusyInput): ComposerBusy {
  const running = activeRun(detail);
  const sparks = detail && running ? runSparks(detail, running.id) : NO_SPARKS;
  const facts: BusyFacts = {
    wait: busyWait(sparks, input.waitingOn, input.background),
    agent: input.agent,
    queued: goesOn(detail?.queue ?? []).length,
  };
  if (!detail || sparks.length === 0) return { facts, notice: input.notice };
  const reader = sparkReader(sparks);
  const steering = sendNowStatus({
    memberMessages: detail.memberMessages,
    runs: detail.runs,
    reader,
  });
  return { facts, notice: steering ?? input.notice };
}

export function useComposerBusy(
  conversationId: string,
  waitingOn: number,
  background: BackgroundWait | null,
  agent: string,
  notice: string | null,
): ComposerBusy {
  const api = useApi();
  const detail = useQuery({
    queryKey: queryKeys.conversation(conversationId),
    queryFn: () => api.getConversation(conversationId),
    enabled: false,
  });
  return busyOf(detail.data, { waitingOn, background, agent, notice });
}
