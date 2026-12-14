import { z } from 'zod';

const count = z.number().int().nonnegative();
const scope = z.object({ id: z.string(), name: z.string() });
const period = z.object({
  from: z.string(),
  to: z.string(),
  turns: count,
  observed: count,
  withMemory: count,
  correctionRate: z.number().nullable(),
  loopRate: z.number().nullable(),
  meanUsd: z.number().nullable(),
  meanDurationMs: z.number().nullable(),
  meanContext: z.number().nullable(),
});
export const memoryImpactSchema = z.object({
  library: z.object({ learned: count, kept: count, accepted: count, dismissed: count }),
  sparks: z.array(scope),
  camps: z.array(scope),
  providers: z.array(z.string()),
  firstDay: z.string().nullable(),
  before: period.nullable(),
  after: period.nullable(),
  examples: z.array(
    z.object({
      conversationId: z.string(),
      title: z.string(),
      at: z.string(),
      provider: z.string(),
      campKinds: z.array(z.string()),
      aboutMe: count,
      spark: count,
      learned: count,
      camp: count,
      chars: count,
    }),
  ),
});
export type MemoryImpact = z.infer<typeof memoryImpactSchema>;
