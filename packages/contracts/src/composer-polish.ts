import { z } from 'zod';
import { gatedProviderIdSchema } from './provider-ids.ts';

export const POLISH_DRAFT_MAX = 20_000;

export const polishRequestSchema = z.object({
  provider: gatedProviderIdSchema,
  draft: z.string().trim().min(1).max(POLISH_DRAFT_MAX),
});
export type PolishRequest = z.infer<typeof polishRequestSchema>;

export const polishResultSchema = z.object({
  text: z.string(),
  questions: z.array(z.string()),
  model: z.string().nullable(),
  ms: z.number().int().nonnegative(),
});
export type PolishResult = z.infer<typeof polishResultSchema>;
