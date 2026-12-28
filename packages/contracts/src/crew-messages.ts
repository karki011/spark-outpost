import { z } from 'zod';
import { annotationInputSchema } from './annotations.ts';

export const MEMBER_MESSAGE_ACTIVITY = 'member_message';
export const memberMessageStatusSchema = z.enum([
  'queued',
  'delivered',
  'interrupting',
  'sent',
  'missed',
  'continued',
]);
export type MemberMessageStatus = z.infer<typeof memberMessageStatusSchema>;

export const memberMessageUrgencySchema = z.enum(['next', 'now']);
export type MemberMessageUrgency = z.infer<typeof memberMessageUrgencySchema>;

export const memberMessageDelaySchema = z.enum(['held', 'unanswered', 'next_turn']);
export type MemberMessageDelay = z.infer<typeof memberMessageDelaySchema>;

export const memberMessageSchema = z.object({
  id: z.uuid(),
  runId: z.uuid(),
  body: z.string(),
  attachmentIds: z.array(z.uuid()).optional(),
  annotations: z.array(annotationInputSchema).optional(),
  urgency: memberMessageUrgencySchema,
  status: memberMessageStatusSchema,
  messageId: z.uuid().nullable(),
  createdAt: z.string(),
  deliveredAt: z.string().nullable(),
  deliveredRunId: z.uuid().nullable().optional(),
  handedAt: z.string().nullable().optional(),
  delay: memberMessageDelaySchema.nullable().optional(),
  textOffset: z.number().int().nonnegative().nullable().optional(),
  textBefore: z.string().nullable().optional(),
  textHeld: z.number().int().nonnegative().nullable().optional(),
});
export type MemberMessage = z.infer<typeof memberMessageSchema>;

export const queuedMessageSchema = z.object({
  id: z.uuid(),
  content: z.string(),
  position: z.number(),
  continueRunId: z.uuid().nullable(),
  createdAt: z.string(),
  sparkRuleCardId: z.uuid().optional(),
  origin: z.enum(['voice', 'assistant', 'pages', 'chat', 'workflow']).optional(),
  fromChat: z.string().optional(),
  threadNote: z.enum(['report', 'wrap_up', 'suggestion']).optional(),
  reachesWaitingAgent: z.boolean().optional(),
  fromCommand: z.boolean().optional(),
  paused: z.boolean().optional(),
  attachmentIds: z.array(z.uuid()).optional(),
  annotations: z.array(annotationInputSchema).optional(),
});
export type QueuedMessage = z.infer<typeof queuedMessageSchema>;
