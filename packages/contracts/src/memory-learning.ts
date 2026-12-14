import { z } from 'zod';
import { memoryLearnedEntrySchema } from './memory-learned-entry.ts';
import { MEMORY_COMMAND_TEXT_MAX_LENGTH, memoryCommandResultSchema } from './spark-memory.ts';

export const MEMORY_LEARNED_SCOPE_LINES = 10;
export const MEMORY_LEARNED_SCOPE_CHARS = 1000;
export const MEMORY_LEARNED_WORKSPACE_LINES = 100;
export const MEMORY_LEARNED_EVIDENCE_MAX = 5;
export const MEMORY_LEARNED_REQUESTS = 3;
export const MEMORY_LEARNED_DAYS = 2;
export const MEMORY_LEARNED_CAMPS = 2;
export const MEMORY_LEARNED_PAUSE_DAYS = 90;
export const MEMORY_LEARNED_TURN_LINES = 3;
export const MEMORY_LEARNED_TURN_CHARS = 600;

export const MEMORY_LEARNED_TEMPLATES = {
  reply_length: {
    short: 'Keep replies short.',
    detailed: 'Give detailed replies.',
  },
  pr_summary_length: {
    short: 'Keep PR summaries short.',
    detailed: 'Write detailed PR summaries.',
  },
  bullets: {
    use: 'Use bullet points for lists.',
    avoid: 'Write in prose, not bullet points.',
  },
  summary_order: {
    first: 'Start with the summary.',
    last: 'Put the summary at the end.',
  },
} as const;

export type MemoryLearnedCategory = keyof typeof MEMORY_LEARNED_TEMPLATES;

export const MEMORY_LEARNED_CATEGORIES = Object.keys(
  MEMORY_LEARNED_TEMPLATES,
) as MemoryLearnedCategory[];

export interface MemoryLearnedPreference {
  category: MemoryLearnedCategory;
  value: string;
}

export function memoryLearnedText(category: string, value: string): string | null {
  const values: Record<string, string> | undefined = Object.hasOwn(
    MEMORY_LEARNED_TEMPLATES,
    category,
  )
    ? MEMORY_LEARNED_TEMPLATES[category as MemoryLearnedCategory]
    : undefined;
  return values && Object.hasOwn(values, value) ? (values[value] ?? null) : null;
}

const count = z.number().int().nonnegative();

export const memoryLearningLimitsSchema = z.object({
  scopeLines: count,
  scopeChars: count,
  workspaceLines: count,
  turnLines: count,
  turnChars: count,
  pauseDays: count,
  requests: count,
  days: count,
  camps: count,
});
export type MemoryLearningLimits = z.infer<typeof memoryLearningLimitsSchema>;

export const MEMORY_LEARNING_LIMITS: MemoryLearningLimits = {
  scopeLines: MEMORY_LEARNED_SCOPE_LINES,
  scopeChars: MEMORY_LEARNED_SCOPE_CHARS,
  workspaceLines: MEMORY_LEARNED_WORKSPACE_LINES,
  turnLines: MEMORY_LEARNED_TURN_LINES,
  turnChars: MEMORY_LEARNED_TURN_CHARS,
  pauseDays: MEMORY_LEARNED_PAUSE_DAYS,
  requests: MEMORY_LEARNED_REQUESTS,
  days: MEMORY_LEARNED_DAYS,
  camps: MEMORY_LEARNED_CAMPS,
};

export const memoryLearningStateSchema = z.object({
  suggestionsEnabled: z.boolean(),
  enabled: z.boolean(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  limits: memoryLearningLimitsSchema,
  saved: count,
  learned: count,
  paused: count,
  full: z.boolean(),
  entries: z.array(memoryLearnedEntrySchema),
});
export type MemoryLearningState = z.infer<typeof memoryLearningStateSchema>;

export const memoryLearningSettingSchema = z.object({
  enabled: z.boolean(),
  noticed: z.boolean().optional(),
});
export type MemoryLearningSetting = z.infer<typeof memoryLearningSettingSchema>;

export const keepMemoryLearnedSchema = z.object({
  operationId: z.uuid(),
  text: z.string().max(MEMORY_COMMAND_TEXT_MAX_LENGTH).optional(),
});
export type KeepMemoryLearned = z.infer<typeof keepMemoryLearnedSchema>;

export const keepMemoryLearnedResponseSchema = z.object({
  result: memoryCommandResultSchema,
  state: memoryLearningStateSchema,
});
export type KeepMemoryLearnedResponse = z.infer<typeof keepMemoryLearnedResponseSchema>;
