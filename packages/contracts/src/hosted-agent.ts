import { z } from 'zod';
import { hostedProviderIdSchema } from './hosted-providers.ts';
import {
  HOSTED_TASK_MAX_LENGTH,
  baseBranchSchema,
  hostedPublishChoiceSchema,
} from './hosted-runs.ts';
import { sparkRunStatusSchema } from './spark-run-status.ts';
import { threadPullStateSchema } from './thread-status.ts';

export const AGENT_TOKEN_PREFIX = 'spark_agent_';
export const AGENT_TOKEN_DAYS = [7, 30, 90] as const;
export const AGENT_TOKEN_NAME_MAX = 60;
export const AGENT_SUMMARY_MAX = 4_000;
export const AGENT_CALLBACK_URL_MAX = 500;
export const AGENT_SIGNATURE_HEADER = 'x-spark-signature';
export const AGENT_EVENT_HEADER = 'x-spark-event';

export const agentScopeSchema = z.enum(['run:create', 'run:read', 'run:followup']);
export type AgentScope = z.infer<typeof agentScopeSchema>;

export const agentTokenSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  repositories: z.array(z.string()),
  scopes: z.array(agentScopeSchema),
  pullRequests: z.boolean(),
  owner: z.string().nullable(),
  yours: z.boolean(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string(),
});
export type AgentToken = z.infer<typeof agentTokenSchema>;

export const agentTokenListSchema = z.object({ tokens: z.array(agentTokenSchema) });
export type AgentTokenList = z.infer<typeof agentTokenListSchema>;

export const createAgentTokenRequestSchema = z.strictObject({
  name: z.string().trim().min(1, 'Name the token.').max(AGENT_TOKEN_NAME_MAX),
  repositories: z.array(z.string().min(1).max(300)).min(1, 'Pick a repository.').max(20),
  scopes: z.array(agentScopeSchema).min(1, 'Pick what it may do.'),
  pullRequests: z.boolean().default(false),
  days: z.literal(AGENT_TOKEN_DAYS),
});
export type CreateAgentTokenRequest = z.infer<typeof createAgentTokenRequestSchema>;

export const createAgentTokenResponseSchema = z.object({
  token: agentTokenSchema,
  secret: z.string(),
  signingKey: z.string(),
});
export type CreateAgentTokenResponse = z.infer<typeof createAgentTokenResponseSchema>;

export const agentPublishSchema = z.enum(['pr', 'keep']);
export type AgentPublish = z.infer<typeof agentPublishSchema>;

export const startAgentRunRequestSchema = z.strictObject({
  repo: z.string().min(1).max(300),
  task: z.string().trim().min(1, 'Write a task.').max(HOSTED_TASK_MAX_LENGTH),
  baseBranch: baseBranchSchema.optional(),
  provider: hostedProviderIdSchema.optional(),
  model: z.string().min(1).max(100).optional(),
  publish: agentPublishSchema.default('keep'),
  callbackUrl: z.string().min(1).max(AGENT_CALLBACK_URL_MAX).optional(),
  requestId: z.uuid().optional(),
});
export type StartAgentRunRequest = z.infer<typeof startAgentRunRequestSchema>;

export const agentFollowUpRequestSchema = z.strictObject({
  text: z.string().trim().min(1, 'Write a message.').max(HOSTED_TASK_MAX_LENGTH),
  requestId: z.uuid().optional(),
});
export type AgentFollowUpRequest = z.infer<typeof agentFollowUpRequestSchema>;

export const agentRunViewSchema = z.object({
  runId: z.uuid(),
  status: sparkRunStatusSchema,
  working: z.boolean(),
  pendingCards: z.array(z.object({ id: z.uuid(), title: z.string() })),
  branch: z.string().nullable(),
  prUrl: z.string().nullable(),
  prState: threadPullStateSchema.nullable(),
  publish: hostedPublishChoiceSchema.nullable(),
  summary: z.string().nullable(),
});
export type AgentRunView = z.infer<typeof agentRunViewSchema>;

export const agentRunEventSchema = z.enum([
  'run.needs_you',
  'run.pull_request',
  'run.finished',
  'run.failed',
  'run.stopped',
]);
export type AgentRunEvent = z.infer<typeof agentRunEventSchema>;

export const agentCallbackBodySchema = z.object({
  event: agentRunEventSchema,
  sentAt: z.string(),
  run: agentRunViewSchema,
});
export type AgentCallbackBody = z.infer<typeof agentCallbackBodySchema>;
