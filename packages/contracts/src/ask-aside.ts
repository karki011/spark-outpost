import { z } from 'zod';
import { gatedProviderIdSchema } from './provider-ids.ts';

const line = z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) });
export const asideRequestSchema = z.object({
  provider: gatedProviderIdSchema,
  context: z.array(line).max(8),
  history: z.array(line).max(6),
  question: z.string().trim().min(1).max(2000),
});
export type AsideRequest = z.infer<typeof asideRequestSchema>;
export const asideAnswerSchema = z.object({ text: z.string().min(1) });
