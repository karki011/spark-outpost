import {
  CHAT_HABIT_TEXT_MAX_LENGTH,
  CHAT_HABITS_PER_CHAT,
  chatHabitKindSchema,
  chatOutcomeSchema,
  chatReviewReplySchema,
  memoryLineKey,
  type ChatHabitKind,
  type ChatOutcome,
} from '@spark-outpost/contracts';
import { looksSecret } from '../memory/line-text.ts';
import { oneLine } from '../digest/text.ts';
import { jsonReply } from './json-reply.ts';
import { loosensSafety } from './loosens.ts';
import type { SentChat } from './review-prompt.ts';

export interface ReviewedHabit {
  messageId: string;
  kind: ChatHabitKind;
  text: string;
}

export interface ChatReviewResult {
  chatId: string;
  through: string;
  state: 'labelled' | 'refused' | 'failed';
  outcome: ChatOutcome | null;
  habits: ReviewedHabit[];
}

interface RawHabit {
  messageId: string;
  kind: string;
  text: string;
}

function keptHabits(raw: readonly RawHabit[], sent: SentChat): ReviewedHabit[] {
  const allowed = new Set(sent.messageIds);
  const seen = new Set<string>();
  const habits: ReviewedHabit[] = [];
  for (const habit of raw) {
    const kind = chatHabitKindSchema.safeParse(habit.kind);
    const text = oneLine(habit.text);
    const key = memoryLineKey(text);
    const usable =
      kind.success &&
      allowed.has(habit.messageId) &&
      text.length > 0 &&
      text.length <= CHAT_HABIT_TEXT_MAX_LENGTH &&
      !looksSecret(text) &&
      !loosensSafety(text) &&
      !seen.has(key);
    if (!usable) continue;
    seen.add(key);
    habits.push({ messageId: habit.messageId, kind: kind.data, text });
    if (habits.length === CHAT_HABITS_PER_CHAT) break;
  }
  return habits;
}

export function failedReviews(sent: readonly SentChat[]): ChatReviewResult[] {
  return sent.map((chat) => ({
    chatId: chat.chatId,
    through: chat.through,
    state: 'failed',
    outcome: null,
    habits: [],
  }));
}

export function parseReviewReply(text: string, sent: readonly SentChat[]): ChatReviewResult[] {
  const reply = chatReviewReplySchema.safeParse(jsonReply(text));
  if (!reply.success) return failedReviews(sent);
  const byChat = new Map(reply.data.chats.map((chat) => [chat.chatId, chat] as const));
  return sent.map((chat): ChatReviewResult => {
    const answer = byChat.get(chat.chatId);
    const base = { chatId: chat.chatId, through: chat.through, outcome: null, habits: [] };
    if (!answer) return { ...base, state: 'failed' };
    if (answer.refused) return { ...base, state: 'refused' };
    const outcome = chatOutcomeSchema.safeParse(answer.outcome);
    return {
      ...base,
      state: 'labelled',
      outcome: outcome.success ? outcome.data : 'unclear',
      habits: keptHabits(answer.habits, chat),
    };
  });
}
