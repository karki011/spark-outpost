import { z } from 'zod';
import { chatRefSchema } from './chat-ref.ts';
import { involvementLevelSchema } from './involvement-levels.ts';
import { threadStatusSchema } from './thread-status.ts';
import { threadPullRequestSchema } from './threads.ts';

export const allThreadsQuerySchema = z.object({
  status: z
    .string()
    .optional()
    .transform((value) => (value ? value.split(',').filter(Boolean) : []))
    .pipe(z.array(threadStatusSchema)),
  camp: z.uuid().optional(),
});
export type AllThreadsQuery = z.input<typeof allThreadsQuerySchema>;

export const campThreadRowSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  camp: z.object({ id: z.uuid(), name: z.string() }),
  status: threadStatusSchema,
  branch: z.string().nullable(),
  pullRequest: threadPullRequestSchema.nullable(),
  level: involvementLevelSchema.nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  startedBy: chatRefSchema.nullable(),
  updatedAt: z.string(),
});
export type CampThreadRow = z.infer<typeof campThreadRowSchema>;

export const allThreadsResponseSchema = z.object({ threads: z.array(campThreadRowSchema) });
export type AllThreadsResponse = z.infer<typeof allThreadsResponseSchema>;
