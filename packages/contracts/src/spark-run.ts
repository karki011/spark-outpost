import { z } from 'zod';
import { runStatusSchema } from './runs.ts';
import { sparkRunStatusSchema } from './spark-run-status.ts';

export const SPARK_RUN_TAG_KEY_MAX = 32;
export const SPARK_RUN_TAG_VALUE_MAX = 64;
export const SPARK_RUN_TAGS_PER_CHAT = 20;
export const SPARK_RUN_TAG_FILTERS_MAX = 5;
export const SPARK_RUN_PAGE_MAX = 100;
export const SPARK_RUN_PAGE_DEFAULT = 50;
export const SPARK_RUN_QUERY_MAX = 200;
export const WORK_ITEM_TITLE_MAX = 200;
export const BOARD_RECENT_DAYS = 7;

export const RESERVED_TAG_KEYS = [
  'provider',
  'model',
  'source',
  'way',
  'outcome',
  'environment',
  'spark',
] as const;

const TAG_KEY = /^[a-z][a-z0-9_-]*$/;
const NO_CONTROL_CHARACTERS = /^[^\p{Cc}]*$/u;

export const tagKeySchema = z.string().min(1).max(SPARK_RUN_TAG_KEY_MAX).regex(TAG_KEY);

export const tagValueSchema = z
  .string()
  .trim()
  .min(1)
  .max(SPARK_RUN_TAG_VALUE_MAX)
  .regex(NO_CONTROL_CHARACTERS);

function isReserved(key: string): boolean {
  return (RESERVED_TAG_KEYS as readonly string[]).includes(key);
}

export const tagSchema = z.object({ key: tagKeySchema, value: tagValueSchema });
export type Tag = z.infer<typeof tagSchema>;

const userTagSchema = z.object({
  key: tagKeySchema.refine((key) => !isReserved(key), 'Spark sets this tag itself.'),
  value: tagValueSchema,
});

export const putConversationTagsRequestSchema = z.object({
  tags: z
    .array(userTagSchema)
    .max(SPARK_RUN_TAGS_PER_CHAT)
    .refine(
      (tags) => new Set(tags.map((tag) => tag.key)).size === tags.length,
      'Each key may appear once.',
    ),
});
export type PutConversationTagsRequest = z.infer<typeof putConversationTagsRequestSchema>;

export const conversationTagsResponseSchema = z.object({ tags: z.array(tagSchema) });
export type ConversationTagsResponse = z.infer<typeof conversationTagsResponseSchema>;

export const sparkRunTagSchema = z.object({
  key: z.string(),
  value: z.string(),
  derived: z.boolean(),
});
export type SparkRunTag = z.infer<typeof sparkRunTagSchema>;

export const sparkRunWaySchema = z.enum(['tracked', 'plain']);
export type SparkRunWay = z.infer<typeof sparkRunWaySchema>;

const tagFilterSchema = z
  .string()
  .transform((text) => {
    const colon = text.indexOf(':');
    return colon < 0 ? null : { key: text.slice(0, colon), value: text.slice(colon + 1) };
  })
  .pipe(tagSchema);

const instant = z.iso.datetime({ offset: true });

export const sparkRunFiltersSchema = z.object({
  way: sparkRunWaySchema.optional(),
  tag: z
    .union([tagFilterSchema, z.array(tagFilterSchema).max(SPARK_RUN_TAG_FILTERS_MAX)])
    .transform((tags) => (Array.isArray(tags) ? tags : [tags]))
    .optional(),
  project: z.uuid().optional(),
  q: z.string().trim().max(SPARK_RUN_QUERY_MAX).optional(),
  since: instant.optional(),
});
export type SparkRunFilters = z.infer<typeof sparkRunFiltersSchema>;

export const sparkRunListQuerySchema = sparkRunFiltersSchema.extend({
  status: sparkRunStatusSchema.optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(SPARK_RUN_PAGE_MAX).default(SPARK_RUN_PAGE_DEFAULT),
});
export type SparkRunListQuery = z.infer<typeof sparkRunListQuerySchema>;

const count = z.number().int().nonnegative();
const optionalCount = count.nullable();

export const sparkRunTokensSchema = z.object({
  input: optionalCount,
  output: optionalCount,
  cachedRead: optionalCount,
  cachedWrite: optionalCount,
  thought: optionalCount,
  total: optionalCount,
  subagent: optionalCount,
});
export type SparkRunTokens = z.infer<typeof sparkRunTokensSchema>;

export const sparkRunMeasuresSchema = z.object({
  queuedMs: optionalCount,
  workingMs: optionalCount,
  tokens: sparkRunTokensSchema,
  costUsd: z.number().nonnegative().nullable(),
  costSource: z.enum(['reported', 'estimated']).nullable(),
  toolCalls: optionalCount,
  cardsAsked: count,
  cardWaitMs: count,
  filesChanged: optionalCount,
  openedPullRequest: z.boolean(),
});
export type SparkRunMeasures = z.infer<typeof sparkRunMeasuresSchema>;

export const sparkRunPullRequestSchema = z.object({
  url: z.string(),
  number: z.number().int().positive(),
  state: z.enum(['open', 'merged', 'closed']),
});
export type SparkRunPullRequest = z.infer<typeof sparkRunPullRequestSchema>;

export const sparkRunWaitingCardSchema = z.object({
  id: z.uuid(),
  kind: z.string(),
  title: z.string(),
});
export type SparkRunWaitingCard = z.infer<typeof sparkRunWaitingCardSchema>;

export const sparkRunSchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid(),
  chatTitle: z.string(),
  chatArchived: z.boolean(),
  terminal: z.boolean(),
  status: sparkRunStatusSchema,
  runStatus: runStatusSchema,
  error: z.string().nullable(),
  way: sparkRunWaySchema,
  source: z.string().nullable(),
  provider: z.string(),
  model: z.string().nullable(),
  effort: z.string().nullable(),
  projectIds: z.array(z.uuid()),
  branch: z.string().nullable(),
  pullRequest: sparkRunPullRequestSchema.nullable(),
  waitingCard: sparkRunWaitingCardSchema.nullable(),
  workItemId: z.uuid().nullable(),
  tags: z.array(sparkRunTagSchema),
  createdAt: instant,
  startedAt: instant.nullable(),
  finishedAt: instant.nullable(),
  measures: sparkRunMeasuresSchema,
});
export type SparkRun = z.infer<typeof sparkRunSchema>;

export const sparkRunListResponseSchema = z.object({
  runs: z.array(sparkRunSchema),
  nextCursor: z.uuid().nullable(),
});
export type SparkRunListResponse = z.infer<typeof sparkRunListResponseSchema>;

export const sparkRunSummaryResponseSchema = z.object({
  counts: z.record(sparkRunStatusSchema, count),
});
export type SparkRunSummaryResponse = z.infer<typeof sparkRunSummaryResponseSchema>;

export const workItemStatusSchema = z.enum(['open', 'closed']);
export type WorkItemStatus = z.infer<typeof workItemStatusSchema>;

export const workItemSourceSchema = z.enum(['user']);

const workItemTitleSchema = z.string().trim().min(1).max(WORK_ITEM_TITLE_MAX);

export const workItemSchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid(),
  title: z.string(),
  status: workItemStatusSchema,
  column: sparkRunStatusSchema,
  source: workItemSourceSchema,
  sourceKey: z.string().nullable(),
  createdAt: instant,
  updatedAt: instant,
  closedAt: instant.nullable(),
});
export type WorkItem = z.infer<typeof workItemSchema>;

export const createWorkItemRequestSchema = z.object({
  conversationId: z.uuid(),
  title: workItemTitleSchema.optional(),
});
export type CreateWorkItemRequest = z.infer<typeof createWorkItemRequestSchema>;

export const updateWorkItemRequestSchema = z
  .object({ title: workItemTitleSchema.optional(), status: workItemStatusSchema.optional() })
  .refine((body) => body.title !== undefined || body.status !== undefined, 'Change something.');
export type UpdateWorkItemRequest = z.infer<typeof updateWorkItemRequestSchema>;

export const boardChatSchema = z.object({
  conversationId: z.uuid(),
  chatTitle: z.string(),
  chatArchived: z.boolean(),
  status: sparkRunStatusSchema,
  latestRun: sparkRunSchema.nullable(),
  tags: z.array(sparkRunTagSchema),
});
export type BoardChat = z.infer<typeof boardChatSchema>;

export const boardCardSchema = z.object({ workItem: workItemSchema, chat: boardChatSchema });
export type BoardCard = z.infer<typeof boardCardSchema>;

export const boardColumnSchema = z.object({
  status: sparkRunStatusSchema,
  cards: z.array(boardCardSchema),
});
export type BoardColumn = z.infer<typeof boardColumnSchema>;

export const sparkRunBoardResponseSchema = z.object({
  columns: z.array(boardColumnSchema),
  noWorkItem: z.array(boardChatSchema),
  recentDays: z.number().int().positive(),
});
export type SparkRunBoardResponse = z.infer<typeof sparkRunBoardResponseSchema>;

export const workEventKindSchema = z.enum([
  'opened',
  'status_changed',
  'closed',
  'reopened',
  'title_changed',
]);
export type WorkEventKind = z.infer<typeof workEventKindSchema>;

export const workEventCauseSchema = z.enum(['user']);
export type WorkEventCause = z.infer<typeof workEventCauseSchema>;

export const workHistoryEntrySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('work_event'),
    at: instant,
    event: workEventKindSchema,
    cause: workEventCauseSchema,
  }),
  z.object({ kind: z.literal('run_started'), at: instant, runId: z.uuid() }),
  z.object({
    kind: z.literal('run_finished'),
    at: instant,
    runId: z.uuid(),
    status: sparkRunStatusSchema,
  }),
]);
export type WorkHistoryEntry = z.infer<typeof workHistoryEntrySchema>;

export const sparkRunTotalsSchema = sparkRunMeasuresSchema
  .omit({ costSource: true, openedPullRequest: true })
  .extend({ runs: count, pullRequestsOpened: count });
export type SparkRunTotals = z.infer<typeof sparkRunTotalsSchema>;

export const workItemDetailSchema = z.object({
  workItem: workItemSchema,
  chat: boardChatSchema,
  totals: sparkRunTotalsSchema,
  history: z.array(workHistoryEntrySchema),
});
export type WorkItemDetail = z.infer<typeof workItemDetailSchema>;
