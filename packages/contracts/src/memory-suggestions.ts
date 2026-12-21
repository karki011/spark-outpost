import { z } from 'zod';
import { memoryPreviewEvidenceSchema, memoryPreviewTargetSchema } from './memory-preview.ts';
import { MEMORY_COMMAND_TEXT_MAX_LENGTH, memoryCommandResultSchema } from './spark-memory.ts';

export const MEMORY_SUGGESTIONS_PENDING_MAX = 20;
export const MEMORY_SUGGESTION_DAYS = 30;
export const MEMORY_SUGGESTION_EVIDENCE_MAX = 5;
export const MEMORY_REVIEW_CHANGES_PER_DAY = 20;
export const MEMORY_REVIEW_DETAIL_DAYS = 30;
export const MEMORY_REVIEW_BATCHES_PER_DAY = 10;

export const memorySuggestionConflictSchema = z.enum(['suggestion']);
export type MemorySuggestionConflict = z.infer<typeof memorySuggestionConflictSchema>;

export const memorySuggestionSchema = z.object({
  id: z.uuid(),
  target: memoryPreviewTargetSchema,
  text: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
  conflict: memorySuggestionConflictSchema.nullable(),
  replaces: z.object({ lineId: z.uuid(), text: z.string() }).nullable(),
  evidence: z.array(memoryPreviewEvidenceSchema),
});
export type MemorySuggestion = z.infer<typeof memorySuggestionSchema>;

export const memoryReviewWaitSchema = z.enum(['paused', 'no_provider', 'busy']);
export type MemoryReviewWait = z.infer<typeof memoryReviewWaitSchema>;

const count = z.number().int().nonnegative();

export const memorySuggestionsStateSchema = z.object({
  historyEnabled: z.boolean(),
  enabled: z.boolean(),
  since: z.string().nullable(),
  reviewing: z.boolean(),
  waitingOn: memoryReviewWaitSchema.nullable(),
  lastReviewedAt: z.string().nullable(),
  chatsReadToday: count,
  suggestions: z.array(memorySuggestionSchema),
  dismissed: count,
});
export type MemorySuggestionsState = z.infer<typeof memorySuggestionsStateSchema>;

export const memorySuggestionsSettingSchema = z.object({ enabled: z.boolean() });

export const acceptMemorySuggestionSchema = z.object({
  operationId: z.uuid(),
  text: z.string().max(MEMORY_COMMAND_TEXT_MAX_LENGTH).optional(),
  lineId: z.uuid().optional(),
});
export type AcceptMemorySuggestion = z.infer<typeof acceptMemorySuggestionSchema>;

export const acceptMemorySuggestionResponseSchema = z.object({
  result: memoryCommandResultSchema,
  state: memorySuggestionsStateSchema,
});
export type AcceptMemorySuggestionResponse = z.infer<typeof acceptMemorySuggestionResponseSchema>;
