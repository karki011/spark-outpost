import { z } from 'zod';
import { chatRefSchema } from './chat-ref.ts';
import { involvementLevelSchema } from './involvement-levels.ts';
import { isDefaultCampTitle } from './projects.ts';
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
  ranModel: z.string().nullable().default(null),
  startedBy: chatRefSchema.nullable(),
  startedByYou: z.boolean().optional(),
  updatedAt: z.string(),
});
export type CampThreadRow = z.infer<typeof campThreadRowSchema>;

export const allThreadsResponseSchema = z.object({ threads: z.array(campThreadRowSchema) });
export type AllThreadsResponse = z.infer<typeof allThreadsResponseSchema>;

export const STARTED_BY_YOU = 'Started by you, from a suggestion';

export function threadStartedBy(
  row: Pick<CampThreadRow, 'startedBy' | 'startedByYou'>,
): string | null {
  if (row.startedByYou) return STARTED_BY_YOU;
  if (!row.startedBy) return null;
  const by = isDefaultCampTitle(row.startedBy.title)
    ? 'the camp conversation'
    : row.startedBy.title;
  return `Started by ${by}`;
}
