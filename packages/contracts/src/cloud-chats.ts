import { z } from 'zod';
import { HOSTED_TASK_MAX_LENGTH, hostedRunViewSchema } from './hosted-runs.ts';
import { sparkRunStatusSchema } from './spark-run-status.ts';

export const CLOUD_CHAT_TITLE_MAX = 200;

export const cloudChatStartSchema = z.enum(['starting', 'started', 'failed']);
export type CloudChatStart = z.infer<typeof cloudChatStartSchema>;

export const cloudChatSchema = z.object({
  id: z.uuid(),
  connectionId: z.uuid().nullable(),
  sparkName: z.string(),
  sparkOrigin: z.string(),
  title: z.string(),
  projectId: z.uuid().nullable(),
  status: sparkRunStatusSchema.nullable(),
  working: z.boolean(),
  start: cloudChatStartSchema,
  startError: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  archived: z.boolean(),
});
export type CloudChat = z.infer<typeof cloudChatSchema>;

export const cloudChatListSchema = z.object({ chats: z.array(cloudChatSchema) });
export type CloudChatList = z.infer<typeof cloudChatListSchema>;

export const cloudChatPageSchema = z.object({
  chat: cloudChatSchema,
  view: hostedRunViewSchema.nullable(),
  problem: z.string().nullable(),
});
export type CloudChatPage = z.infer<typeof cloudChatPageSchema>;

export const startCloudChatRequestSchema = z.strictObject({
  id: z.uuid(),
  messageId: z.uuid(),
  connectionId: z.uuid(),
  projectId: z.uuid().nullable(),
  task: z.string().trim().min(1, 'Write a task.').max(HOSTED_TASK_MAX_LENGTH),
});
export type StartCloudChatRequest = z.infer<typeof startCloudChatRequestSchema>;

export const settledCloudStartSchema = z.object({ chat: cloudChatSchema.nullable() });
export type SettledCloudStart = z.infer<typeof settledCloudStartSchema>;

export const updateCloudChatRequestSchema = z.strictObject({
  title: z.string().trim().min(1).max(CLOUD_CHAT_TITLE_MAX).optional(),
  archived: z.boolean().optional(),
});
export type UpdateCloudChatRequest = z.infer<typeof updateCloudChatRequestSchema>;

export const cloudTargetSchema = z.object({
  connectionId: z.uuid(),
  name: z.string(),
  available: z.boolean(),
  reason: z.string().nullable(),
  repository: z.string().nullable(),
});
export type CloudTarget = z.infer<typeof cloudTargetSchema>;

export const cloudTargetListSchema = z.object({ targets: z.array(cloudTargetSchema) });
export type CloudTargetList = z.infer<typeof cloudTargetListSchema>;

export function cloudChatTitle(task: string): string {
  const line = task.trim().split('\n')[0]!.trim();
  return [...line].slice(0, 80).join('') || 'Cloud chat';
}
