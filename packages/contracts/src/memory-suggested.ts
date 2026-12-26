import { z } from 'zod';
import { campSectionSchema } from './camp-section.ts';
import { memoryCommandResultSchema } from './spark-memory.ts';

export const MEMORY_SUGGESTED_WAITING_MAX = 5;

export const suggestedLineSchema = z.object({
  id: z.uuid(),
  text: z.string(),
  section: campSectionSchema.nullable(),
  conversationId: z.uuid().nullable(),
  conversationTitle: z.string().nullable(),
  readOutside: z.boolean(),
  createdAt: z.string(),
});
export type SuggestedLine = z.infer<typeof suggestedLineSchema>;

export const aboutMeSuggestedSchema = z.object({ suggested: z.array(suggestedLineSchema) });
export type AboutMeSuggested = z.infer<typeof aboutMeSuggestedSchema>;

export const dismissSuggestedRequestSchema = z.strictObject({ campId: z.uuid().nullable() });

export const keepSuggestedRequestSchema = z.strictObject({
  operationId: z.uuid(),
  campId: z.uuid().nullable(),
});

export const keepSuggestedResponseSchema = z.object({ result: memoryCommandResultSchema });
export type KeepSuggestedResponse = z.infer<typeof keepSuggestedResponseSchema>;
