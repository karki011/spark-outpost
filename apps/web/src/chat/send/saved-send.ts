import type {
  ConversationDetail,
  SendMessageResponse,
  SendOutcome,
} from '@spark-outpost/contracts';

export function acceptedIds(
  detail: Pick<ConversationDetail, 'messages' | 'queue' | 'memberMessages'>,
): ReadonlySet<string> {
  const accepted = [detail.messages, detail.queue ?? [], detail.memberMessages ?? []];
  return new Set(accepted.flatMap((list) => list.map((message) => message.id)));
}

export function withSavedSend(
  detail: ConversationDetail,
  saved: SendOutcome | Partial<SendMessageResponse>,
): ConversationDetail {
  if ('queue' in saved) return { ...detail, queue: saved.queue };
  const { message, run } = saved;
  if (!message || !run) return detail;
  const hasMessage = detail.messages.some((entry) => entry.id === message.id);
  const hasRun = detail.runs.some((entry) => entry.id === run.id);
  if (hasMessage && hasRun) return detail;
  return {
    ...detail,
    messages: hasMessage ? detail.messages : [...detail.messages, message],
    runs: hasRun ? detail.runs : [...detail.runs, run],
  };
}
