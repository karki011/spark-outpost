import { z } from 'zod';
import { meetingLineSchema, meetingLiveWordsSchema } from './meetings.ts';

const mode = z.enum(['listen', 'assist', 'auto']);
const pause = z
  .number()
  .int()
  .refine((value) => [450, 650, 1200, 2000].includes(value));
export const assistantActionSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('configure'),
    mode: mode.optional(),
    pauseMs: pause.optional(),
    phoneOnly: z.boolean().optional(),
  }),
  z.strictObject({
    kind: z.literal('ask'),
    question: z.string().trim().min(1).max(4000),
    requestId: z.uuid(),
  }),
  z.strictObject({
    kind: z.literal('suggestReply'),
    guidance: z.string().trim().max(4000),
    requestId: z.uuid(),
  }),
  z.strictObject({ kind: z.literal('cancel') }),
  z.strictObject({ kind: z.literal('requestScreen'), requestId: z.uuid() }),
  z.strictObject({
    kind: z.literal('dismissScreen'),
    requestId: z.uuid(),
    added: z.boolean(),
  }),
  z.strictObject({ kind: z.literal('stop') }),
]);
export type AssistantAction = z.infer<typeof assistantActionSchema>;
export const assistantStateSchema = z.object({
  mode,
  pauseMs: pause,
  phoneOnly: z.boolean(),
  busy: z.boolean(),
  partial: z.string(),
  error: z.string().nullable(),
  entries: z.array(
    z.object({ id: z.string(), question: z.string(), answer: z.string(), createdAt: z.string() }),
  ),
});
export type AssistantState = z.infer<typeof assistantStateSchema>;
export const assistantViewSchema = assistantStateSchema.extend({
  screenRequest: z
    .object({ requestId: z.uuid(), state: z.enum(['waiting', 'added', 'declined']) })
    .nullable(),
  id: z.uuid(),
  title: z.string(),
  startedAt: z.string(),
  goal: z.string(),
  userNotes: z.string(),
  files: z.array(z.object({ id: z.string(), name: z.string() })),
  lines: z.array(meetingLineSchema),
  words: z.array(meetingLiveWordsSchema),
});
export type AssistantView = z.infer<typeof assistantViewSchema>;
export const assistantRequestSchema = z.strictObject({
  id: z.uuid(),
  action: assistantActionSchema,
});
