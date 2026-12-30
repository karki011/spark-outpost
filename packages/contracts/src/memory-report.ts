import { z } from 'zod';

const bytesSchema = z.number().int().nonnegative();

export const serverMemorySchema = z.object({
  server: bytesSchema,
  database: bytesSchema,
  agents: z.object({ count: z.number().int().nonnegative(), bytes: bytesSchema }),
});
export type ServerMemory = z.infer<typeof serverMemorySchema>;

export const appMemorySchema = bytesSchema;
