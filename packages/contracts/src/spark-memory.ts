import { z } from 'zod';
import {
  ABOUT_ME_LINE_MAX_LENGTH,
  ABOUT_ME_MAX_CHARS,
  aboutMeHeadingLevel,
  hasHiddenText,
  memoryLineText,
  spacedLine,
} from './about-me.ts';
import { campSectionSchema } from './camp-section.ts';
import { memoryLearnedEntrySchema } from './memory-learned-entry.ts';
import { TEAMMATE_NAME_MAX } from './teammates.ts';

export const MEMORY_LINE_MAX_LENGTH = ABOUT_ME_LINE_MAX_LENGTH;
export const SPARK_MEMORY_MAX_CHARS = ABOUT_ME_MAX_CHARS;
export const SPARK_MEMORY_MAX_LINES = 20;
export const MEMORY_COMMAND_TEXT_MAX_LENGTH = 4000;
export const MEMORY_UNDO_DAYS = 30;

export const memoryLineProblemSchema = z.enum([
  'empty',
  'too_long',
  'multiline',
  'heading',
  'hidden',
]);
export type MemoryLineProblem = z.infer<typeof memoryLineProblemSchema>;

export function memoryLineProblem(raw: string): MemoryLineProblem | null {
  if (/[\r\n]/.test(raw.trim())) return 'multiline';
  const text = memoryLineText(raw);
  if (text === '') return 'empty';
  if (hasHiddenText(spacedLine(raw.trim()))) return 'hidden';
  if (aboutMeHeadingLevel(text) > 0) return 'heading';
  return text.length > MEMORY_LINE_MAX_LENGTH ? 'too_long' : null;
}

export const memoryTargetSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('spark'),
    sparkId: z.uuid(),
    expectedName: z.string().trim().min(1).max(TEAMMATE_NAME_MAX),
  }),
  z.object({ kind: z.literal('about_me') }),
  z.object({
    kind: z.literal('camp'),
    campId: z.uuid(),
    expectedName: z.string().min(1),
    section: campSectionSchema,
  }),
]);
export type MemoryTarget = z.infer<typeof memoryTargetSchema>;

export const memoryCommandSchema = z.object({
  operationId: z.uuid(),
  target: memoryTargetSchema,
  text: z.string().max(MEMORY_COMMAND_TEXT_MAX_LENGTH),
  origin: z.object({ conversationId: z.uuid().nullable() }),
});
export type MemoryCommand = z.infer<typeof memoryCommandSchema>;

export const memoryOutcomeSchema = z.enum([
  'added',
  'updated',
  'duplicate',
  'full',
  'secret',
  'forgotten',
  'target_mismatch',
  'invalid',
]);
export type MemoryOutcome = z.infer<typeof memoryOutcomeSchema>;

export const memoryReasonSchema = z.enum([
  'renamed',
  'no_camp',
  'missing',
  ...memoryLineProblemSchema.options,
]);
export type MemoryReason = z.infer<typeof memoryReasonSchema>;

export const memoryDestinationSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('spark'),
    sparkId: z.uuid().nullable(),
    name: z.string().nullable(),
  }),
  z.object({ kind: z.literal('about_me') }),
  z.object({
    kind: z.literal('camp'),
    campId: z.uuid().nullable(),
    name: z.string().nullable(),
  }),
]);
export type MemoryDestination = z.infer<typeof memoryDestinationSchema>;

export const memoryCommandResultSchema = z.object({
  operationId: z.uuid(),
  outcome: memoryOutcomeSchema,
  reason: memoryReasonSchema.nullable(),
  target: memoryDestinationSchema,
  lineId: z.uuid().nullable(),
  undoUntil: z.string().nullable(),
  undone: z.boolean(),
});
export type MemoryCommandResult = z.infer<typeof memoryCommandResultSchema>;

export const memoryUndoResultSchema = z.object({
  operationId: z.uuid(),
  outcome: z.enum(['undone', 'already_undone', 'changed', 'expired', 'nothing']),
});
export type MemoryUndoResult = z.infer<typeof memoryUndoResultSchema>;

export const memoryNoteSchema = z.object({
  operationId: z.uuid(),
  runId: z.uuid().nullable(),
  at: z.string(),
  outcome: z.enum(['added', 'duplicate', 'full']),
  target: memoryDestinationSchema,
  lineId: z.uuid().nullable(),
  undoUntil: z.string().nullable(),
  undone: z.boolean(),
});
export type MemoryNote = z.infer<typeof memoryNoteSchema>;

export const sparkMemorySourceSchema = z.enum(['chat', 'user']);
export type SparkMemorySource = z.infer<typeof sparkMemorySourceSchema>;

export const sparkMemoryLineSchema = z.object({
  id: z.uuid(),
  text: z.string(),
  source: sparkMemorySourceSchema,
  conversationId: z.uuid().nullable(),
  conversationTitle: z.string().nullable(),
  revision: z.number().int().min(1),
  held: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SparkMemoryLine = z.infer<typeof sparkMemoryLineSchema>;

export const sparkMemoryViewSchema = z.object({
  sparkId: z.uuid(),
  lines: z.array(sparkMemoryLineSchema),
  usedChars: z.number().int().min(0),
  maxChars: z.number().int().min(0),
  maxLines: z.number().int().min(0),
  lineMaxLength: z.number().int().min(0),
  suggestions: z.number().int().min(0),
  learning: z.boolean(),
  learned: z.array(memoryLearnedEntrySchema),
});
export type SparkMemoryView = z.infer<typeof sparkMemoryViewSchema>;

export const addSparkMemoryRequestSchema = z.object({
  operationId: z.uuid(),
  text: z.string().max(MEMORY_COMMAND_TEXT_MAX_LENGTH),
});

export const addSparkMemoryResponseSchema = z.object({
  result: memoryCommandResultSchema,
  view: sparkMemoryViewSchema,
});
export type AddSparkMemoryResponse = z.infer<typeof addSparkMemoryResponseSchema>;

export const editSparkMemoryRequestSchema = z.object({
  text: z.string().max(MEMORY_COMMAND_TEXT_MAX_LENGTH),
  revision: z.number().int().min(1),
});

export const editSparkMemoryOutcomeSchema = z.enum([
  'saved',
  'conflict',
  'duplicate',
  'full',
  'secret',
  'invalid',
]);
export type EditSparkMemoryOutcome = z.infer<typeof editSparkMemoryOutcomeSchema>;

export const editSparkMemoryResponseSchema = z.object({
  outcome: editSparkMemoryOutcomeSchema,
  reason: memoryLineProblemSchema.nullable(),
  revision: z.number().int().positive().nullable(),
  view: sparkMemoryViewSchema,
});
export type EditSparkMemoryResponse = z.infer<typeof editSparkMemoryResponseSchema>;

export interface SparkMemoryBrief {
  name: string;
  lines: readonly string[];
}
