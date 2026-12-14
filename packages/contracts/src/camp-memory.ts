import { z } from 'zod';

const kind = z.enum(['manager', 'test', 'lint', 'typecheck', 'build']);
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
const lesson = z.object({
  kind,
  fingerprint,
  text: z.string().min(1).max(200),
  evidence: z.string().min(1).max(200),
});
const item = lesson.extend({ status: z.enum(['pending', 'kept', 'dismissed', 'stale']) });
export const campMemoryListSchema = z.object({
  camps: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export const campMemoryStateSchema = z.object({
  revision: z.uuid(),
  enabled: z.boolean(),
  timedOut: z.literal(true).optional(),
  lessons: z.array(item).max(5),
});
export const campMemoryActionSchema = z.union([
  z.strictObject({ revision: z.uuid(), action: z.enum(['enable', 'disable']) }),
  z.strictObject({
    revision: z.uuid(),
    action: z.enum(['keep', 'dismiss', 'restore', 'remove']),
    kind,
    fingerprint,
  }),
]);
export type CampLessonKind = z.infer<typeof kind>;
export type CampLesson = z.infer<typeof lesson>;
export type CampLessonItem = z.infer<typeof item>;
export type CampMemoryState = z.infer<typeof campMemoryStateSchema>;
export type CampMemoryAction = z.infer<typeof campMemoryActionSchema>;
export type CampMemoryList = z.infer<typeof campMemoryListSchema>;
