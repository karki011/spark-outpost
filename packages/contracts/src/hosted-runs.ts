import { z } from 'zod';
import { hostedAgentChoiceSchema, hostedProviderIdSchema } from './hosted-providers.ts';
import { sparkRunStatusSchema } from './spark-run-status.ts';

export const HOSTED_TASK_MAX_LENGTH = 20_000;
export const HOSTED_STEPS_SHOWN = 40;

export const hostedRepositorySchema = z.object({
  id: z.string(),
  name: z.string(),
});
export type HostedRepository = z.infer<typeof hostedRepositorySchema>;

export const newRunOptionsSchema = z.object({
  canStart: z.boolean(),
  reason: z.string().nullable(),
  repositories: z.array(hostedRepositorySchema),
  agents: z.array(hostedAgentChoiceSchema).default([]),
});
export type NewRunOptions = z.infer<typeof newRunOptionsSchema>;

export const hostedPublishChoiceSchema = z.enum(['pull_request', 'keep']);
export type HostedPublishChoice = z.infer<typeof hostedPublishChoiceSchema>;

const taskText = z.string().trim().min(1, 'Write a task.').max(HOSTED_TASK_MAX_LENGTH);

export const startHostedRunRequestSchema = z.strictObject({
  id: z.uuid(),
  messageId: z.uuid(),
  task: taskText,
  repositoryId: z.string().min(1).max(300).nullable(),
  publish: hostedPublishChoiceSchema.default('keep'),
  agent: hostedProviderIdSchema.optional(),
  model: z.string().min(1).max(100).optional(),
});
export type StartHostedRunRequest = z.infer<typeof startHostedRunRequestSchema>;

export const hostedFollowUpRequestSchema = z.strictObject({
  messageId: z.uuid(),
  text: taskText,
});
export type HostedFollowUpRequest = z.infer<typeof hostedFollowUpRequestSchema>;

export const hostedCardAnswerSchema = z.strictObject({
  answer: z.enum(['allow', 'deny']),
});
export type HostedCardAnswer = z.infer<typeof hostedCardAnswerSchema>;

export const hostedPublishRequestSchema = z.strictObject({ publish: hostedPublishChoiceSchema });
export type HostedPublishRequest = z.infer<typeof hostedPublishRequestSchema>;

export const hostedPublishResultSchema = z.object({
  outcome: z.enum(['publishing', 'published', 'pushed', 'not_published']),
  line: z.string(),
  branch: z.string().nullable(),
  commit: z.string().nullable(),
  pull: z.object({ number: z.number().int().positive(), url: z.string() }).nullable(),
});
export type HostedPublishResult = z.infer<typeof hostedPublishResultSchema>;

export const hostedStepSchema = z.object({
  name: z.string(),
  done: z.boolean(),
});

export const hostedEntrySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('message'),
    id: z.string(),
    role: z.enum(['user', 'assistant']),
    askedBy: z.enum(['you', 'starter', 'other']).nullable(),
    text: z.string(),
    at: z.string(),
  }),
  z.object({
    kind: z.literal('steps'),
    id: z.string(),
    steps: z.array(hostedStepSchema),
    more: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal('publish'),
    id: z.string(),
    result: hostedPublishResultSchema,
  }),
]);
export type HostedEntry = z.infer<typeof hostedEntrySchema>;

export const hostedCardSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  detail: z.string().nullable(),
  answerable: z.boolean(),
  reason: z.string().nullable(),
});
export type HostedCard = z.infer<typeof hostedCardSchema>;

export const hostedRunViewSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  owner: z.string().nullable(),
  canAct: z.boolean(),
  startedByYou: z.boolean(),
  status: sparkRunStatusSchema,
  working: z.boolean(),
  publish: hostedPublishChoiceSchema.nullable(),
  entries: z.array(hostedEntrySchema),
  cards: z.array(hostedCardSchema),
});
export type HostedRunView = z.infer<typeof hostedRunViewSchema>;

export const startHostedRunResponseSchema = z.object({ id: z.uuid() });
export type StartHostedRunResponse = z.infer<typeof startHostedRunResponseSchema>;
