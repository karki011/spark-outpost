import type { MemoryPreviewEstimate } from '@spark-outpost/contracts';
import type { UnreadText } from '../../persistence/memory-preview-chats.ts';

export const ESTIMATE_CHARS_PER_TOKEN = 4;
export const ESTIMATE_MESSAGE_OVERHEAD_CHARS = 60;
export const ESTIMATE_CHAT_OVERHEAD_CHARS = 180;
export const ESTIMATE_OUTPUT_TOKENS_PER_CHAT = 120;

export interface EstimateInput {
  unread: UnreadText;
  batchChats: number;
  batchChars: number;
  promptChars: number;
  provider: string | null;
  modelLabel: string | null;
  price: { inputPerMillion: number; outputPerMillion: number } | null;
}

export function estimatePreview(input: EstimateInput): MemoryPreviewEstimate {
  const { unread } = input;
  const dataChars =
    unread.chars +
    unread.messages * ESTIMATE_MESSAGE_OVERHEAD_CHARS +
    unread.chats * ESTIMATE_CHAT_OVERHEAD_CHARS;
  const batches =
    unread.chats === 0
      ? 0
      : Math.max(
          Math.ceil(unread.chats / input.batchChats),
          Math.ceil(dataChars / input.batchChars),
        );
  const inputTokens = Math.ceil(
    (dataChars + batches * input.promptChars) / ESTIMATE_CHARS_PER_TOKEN,
  );
  const outputTokens = unread.chats * ESTIMATE_OUTPUT_TOKENS_PER_CHAT;
  const costUsd = input.price
    ? Math.round(
        inputTokens * input.price.inputPerMillion + outputTokens * input.price.outputPerMillion,
      ) / 1_000_000
    : null;
  return {
    chats: unread.chats,
    batches,
    inputTokens,
    outputTokens,
    costUsd,
    provider: input.provider,
    modelLabel: input.modelLabel,
  };
}
