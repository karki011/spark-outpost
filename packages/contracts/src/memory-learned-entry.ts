import { z } from 'zod';
import { memoryPreviewEvidenceSchema, memoryPreviewTargetSchema } from './memory-preview.ts';

export const memoryLearnedPauseSchema = z.enum(['stale', 'conflict', 'unsupported', 'duplicate']);
export type MemoryLearnedPause = z.infer<typeof memoryLearnedPauseSchema>;

export const memoryLearnedEntrySchema = z.object({
  id: z.uuid(),
  target: memoryPreviewTargetSchema,
  text: z.string(),
  paused: memoryLearnedPauseSchema.nullable(),
  learnedAt: z.string(),
  operationId: z.uuid().nullable(),
  undoUntil: z.string().nullable(),
  evidence: z.array(memoryPreviewEvidenceSchema),
});
export type MemoryLearnedEntry = z.infer<typeof memoryLearnedEntrySchema>;
