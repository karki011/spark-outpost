import { z } from 'zod';

export const MEMORY_PREVIEW_EXAMPLES = 20;
export const MEMORY_PREVIEW_EVIDENCE_MAX = 5;
export const MEMORY_PREVIEW_QUOTE_MAX_LENGTH = 240;
export const MEMORY_PREVIEW_RANGE_DAYS = 30;

export const memoryHistoryRangeSchema = z.enum(['30d', 'all']);
export type MemoryHistoryRange = z.infer<typeof memoryHistoryRangeSchema>;

export const memoryPreviewChoiceSchema = z.object({
  range: memoryHistoryRangeSchema,
  includeArchived: z.boolean(),
});
export type MemoryPreviewChoice = z.infer<typeof memoryPreviewChoiceSchema>;

export const memoryHistorySettingSchema = z.object({ enabled: z.boolean() });

export const memoryPreviewExclusionSchema = z.enum([
  'assistant',
  'terminal',
  'builder',
  'camp_conversation',
  'archived',
  'not_typed',
  'before_range',
  'working',
]);
export type MemoryPreviewExclusion = z.infer<typeof memoryPreviewExclusionSchema>;

const count = z.number().int().nonnegative();

const exclusionCountSchema = z.object({ reason: memoryPreviewExclusionSchema, chats: count });

export const memoryPreviewTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('about_me') }),
  z.object({ kind: z.literal('spark'), sparkId: z.string(), name: z.string() }),
]);
export type MemoryPreviewTarget = z.infer<typeof memoryPreviewTargetSchema>;

export const memoryPreviewCoverageSchema = z.object({
  chats: count,
  read: count,
  unreadable: count,
  left: count,
  exclusions: z.array(exclusionCountSchema),
});
export type MemoryPreviewCoverage = z.infer<typeof memoryPreviewCoverageSchema>;

export const memoryPreviewCostBasisSchema = z.enum(['recorded', 'floor']);
export type MemoryPreviewCostBasis = z.infer<typeof memoryPreviewCostBasisSchema>;

export const memoryPreviewEstimateSchema = z.object({
  chats: count,
  batches: count,
  inputTokens: count,
  outputTokens: count,
  costUsd: z.number().nonnegative().nullable(),
  costBasis: memoryPreviewCostBasisSchema.nullable(),
  provider: z.string().nullable(),
  modelLabel: z.string().nullable(),
});
export type MemoryPreviewEstimate = z.infer<typeof memoryPreviewEstimateSchema>;

export const memoryInventorySchema = z.object({
  range: memoryHistoryRangeSchema,
  includeArchived: z.boolean(),
  coverage: memoryPreviewCoverageSchema,
  messages: count,
  oldest: z.string().nullable(),
  newest: z.string().nullable(),
  destinations: z.array(z.object({ target: memoryPreviewTargetSchema, chats: count })),
  estimate: memoryPreviewEstimateSchema,
});
export type MemoryInventory = z.infer<typeof memoryInventorySchema>;

export const memoryPreviewEvidenceSchema = z.object({
  conversationId: z.string(),
  title: z.string(),
  messageId: z.string(),
  quote: z.string(),
  at: z.string(),
});
export type MemoryPreviewEvidence = z.infer<typeof memoryPreviewEvidenceSchema>;

export const memoryPreviewCandidateSchema = z.object({
  id: z.string(),
  target: memoryPreviewTargetSchema,
  text: z.string(),
  alreadySaved: z.boolean(),
  evidence: z.array(memoryPreviewEvidenceSchema),
});
export type MemoryPreviewCandidate = z.infer<typeof memoryPreviewCandidateSchema>;

export const memoryPreviewStatusSchema = z.enum(['running', 'stopped', 'finished']);
export type MemoryPreviewStatus = z.infer<typeof memoryPreviewStatusSchema>;

export const memoryPreviewWaitSchema = z.enum(['paused', 'no_provider']);
export type MemoryPreviewWait = z.infer<typeof memoryPreviewWaitSchema>;

export const memoryPreviewSchema = z.object({
  id: z.string(),
  range: memoryHistoryRangeSchema,
  includeArchived: z.boolean(),
  since: z.string().nullable(),
  status: memoryPreviewStatusSchema,
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  reading: z.boolean(),
  waitingOn: memoryPreviewWaitSchema.nullable(),
  error: z.string().nullable(),
  coverage: memoryPreviewCoverageSchema,
  candidateCount: count,
  candidates: z.array(memoryPreviewCandidateSchema),
  dropped: z.object({ secret: count, safety: count }),
  costUsd: z.number().nonnegative().nullable(),
});
export type MemoryPreview = z.infer<typeof memoryPreviewSchema>;

export const memoryHistoryStateSchema = z.object({
  available: z.boolean(),
  enabled: z.boolean(),
  provider: z.string().nullable(),
  modelLabel: z.string().nullable(),
  preview: memoryPreviewSchema.nullable(),
});
export type MemoryHistoryState = z.infer<typeof memoryHistoryStateSchema>;
