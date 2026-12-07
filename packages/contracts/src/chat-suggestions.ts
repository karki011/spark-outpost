import { z } from 'zod';

export const CHAT_REVIEW_PROMPT_VERSION = 1;
export const CHAT_REVIEW_MIN_CHATS = 2;
export const CHAT_HABIT_TEXT_MAX_LENGTH = 160;
export const CHAT_HABITS_PER_CHAT = 3;
export const SUGGESTION_TITLE_MAX_LENGTH = 80;
export const SUGGESTION_WHY_MAX_LENGTH = 240;
export const SUGGESTION_TEXT_MAX_LENGTH = 1200;
export const SUGGESTIONS_MAX = 5;

export const chatOutcomeSchema = z.enum([
  'completed',
  'partial',
  'blocked',
  'failed',
  'unresolved',
  'unclear',
]);
export type ChatOutcome = z.infer<typeof chatOutcomeSchema>;

export const chatHabitKindSchema = z.enum(['repeated_instruction', 'preference', 'correction']);
export type ChatHabitKind = z.infer<typeof chatHabitKindSchema>;

export const suggestionKindSchema = z.enum(['draft_skill', 'about_me']);
export type SuggestionKind = z.infer<typeof suggestionKindSchema>;

export const chatReviewReplySchema = z.object({
  chats: z
    .array(
      z.object({
        chatId: z.string(),
        outcome: z.string().optional(),
        refused: z.boolean().optional(),
        habits: z
          .array(z.object({ messageId: z.string(), kind: z.string(), text: z.string() }))
          .default([]),
      }),
    )
    .default([]),
});
export type ChatReviewReply = z.infer<typeof chatReviewReplySchema>;

export const suggestionsReplySchema = z.object({
  suggestions: z
    .array(
      z.object({
        kind: z.string(),
        title: z.string(),
        why: z.string(),
        text: z.string(),
        habits: z.array(z.string()).default([]),
      }),
    )
    .default([]),
});
export type SuggestionsReply = z.infer<typeof suggestionsReplySchema>;

const count = z.number().int().nonnegative();

export const chatSuggestionSchema = z.object({
  id: z.string(),
  kind: suggestionKindSchema,
  title: z.string(),
  why: z.string(),
  text: z.string(),
  habits: count,
  chats: z.array(z.object({ conversationId: z.string(), title: z.string() })),
  createdAt: z.string(),
});
export type ChatSuggestion = z.infer<typeof chatSuggestionSchema>;

export const chatSuggestionsStateSchema = z.object({
  available: z.boolean(),
  enabled: z.boolean(),
  running: z.boolean(),
  error: z.string().nullable(),
  reviewed: count,
  waiting: count,
  outcomes: z.array(z.object({ outcome: chatOutcomeSchema, chats: count })),
  suggestions: z.array(chatSuggestionSchema),
  lastRun: z
    .object({
      modelLabel: z.string().nullable(),
      provider: z.string(),
      finishedAt: z.string(),
    })
    .nullable(),
  weekCostUsd: z.number().nullable(),
  refreshableAt: z.string().nullable(),
});
export type ChatSuggestionsState = z.infer<typeof chatSuggestionsStateSchema>;

export const chatSuggestionsSettingSchema = z.object({ enabled: z.boolean() });
