import { z } from 'zod';
import { analyticsWindowSchema } from './analytics.ts';

export const INSIGHT_MIN_TURNS = 20;
export const INSIGHT_MIN_CARDS = 20;
export const INSIGHT_HEAVY_CONTEXT = 0.6;
export const INSIGHT_LOOP_LENGTH = 3;

const count = z.number().int().nonnegative();
const rate = z.number().min(0).max(1);
const money = z.number().nonnegative();

export const insightStateSchema = z.enum(['found', 'clear', 'not_enough_data']);
export type InsightState = z.infer<typeof insightStateSchema>;

export const insightBasisSchema = z.enum(['measured', 'estimated']);
export type InsightBasis = z.infer<typeof insightBasisSchema>;

export const insightChatSchema = z.object({
  conversationId: z.string(),
  title: z.string(),
  count,
  usd: money.nullable(),
});
export type InsightChat = z.infer<typeof insightChatSchema>;

const insightBase = z.object({
  state: insightStateSchema,
  sample: count,
  minSample: count,
  usd: money.nullable(),
  basis: insightBasisSchema.nullable(),
  share: rate.nullable(),
  chats: z.array(insightChatSchema),
});

export const cacheRebuildInsightSchema = insightBase.extend({
  id: z.literal('cache_rebuilds'),
  evidence: z.object({
    rebuilds: count,
    tokens: count,
    afterIdle: count,
    afterModelChange: count,
    other: count,
    unpriced: count,
    fromTurnTotals: count,
  }),
});
export type CacheRebuildInsight = z.infer<typeof cacheRebuildInsightSchema>;

export const contextWeightInsightSchema = insightBase.extend({
  id: z.literal('context_weight'),
  evidence: z.object({ heavyTurns: count, threshold: rate }),
});
export type ContextWeightInsight = z.infer<typeof contextWeightInsightSchema>;

export const effortComparisonSchema = z.object({
  modelLabel: z.string(),
  higher: z.string(),
  lower: z.string(),
  higherTurns: count,
  lowerTurns: count,
  higherTroubleRate: rate,
  lowerTroubleRate: rate,
  higherMeanUsd: money,
  lowerMeanUsd: money,
});
export type EffortComparison = z.infer<typeof effortComparisonSchema>;

export const effortInsightSchema = insightBase.extend({
  id: z.literal('effort'),
  evidence: effortComparisonSchema.nullable(),
});
export type EffortInsight = z.infer<typeof effortInsightSchema>;

export const failureLoopInsightSchema = insightBase.extend({
  id: z.literal('failure_loops'),
  evidence: z.object({ loops: count, turns: count, turnsAfterSecond: count, length: count }),
});
export type FailureLoopInsight = z.infer<typeof failureLoopInsightSchema>;

export const approvalWaitInsightSchema = insightBase.extend({
  id: z.literal('approval_waits'),
  evidence: z.object({
    cards: count,
    allowed: count,
    medianWaitMs: z.number().nonnegative().nullable(),
    totalWaitMs: z.number().nonnegative(),
  }),
});
export type ApprovalWaitInsight = z.infer<typeof approvalWaitInsightSchema>;

export const insightSchema = z.discriminatedUnion('id', [
  cacheRebuildInsightSchema,
  contextWeightInsightSchema,
  effortInsightSchema,
  failureLoopInsightSchema,
  approvalWaitInsightSchema,
]);
export type Insight = z.infer<typeof insightSchema>;
export type InsightId = Insight['id'];

export const workerEfficiencySchema = z.object({
  provider: z.string(),
  model: z.string(),
  tier: z.string(),
  purpose: z.string(),
  tasks: z.number().int(),
  finished: z.number().int(),
  rated: z.number().int(),
  passed: z.number().int(),
  meanMs: z.number().nullable(),
  meanUsd: z.number().nullable(),
  timed: z.number().int(),
  priced: z.number().int(),
  retries: z.number().int(),
  handoffs: z.number().int(),
});
export type WorkerEfficiency = z.infer<typeof workerEfficiencySchema>;
export const analyticsInsightsSchema = z.object({
  workers: z.array(workerEfficiencySchema).optional(),
  window: analyticsWindowSchema,
  totalUsd: money,
  insights: z.array(insightSchema),
  responseTimes: z
    .array(
      z.object({
        provider: z.string(),
        version: z.number().int(),
        count: z.number().int().positive(),
        medianMs: z.number().int().nonnegative(),
      }),
    )
    .optional(),
});
export type AnalyticsInsights = z.infer<typeof analyticsInsightsSchema>;
