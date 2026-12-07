import type { AnalyticsInsights, AnalyticsWindow, Insight } from '@spark-outpost/contracts';
import { approvalFacts, insightTurns } from '../persistence/analytics-insights.ts';
import type { Queryable } from '../persistence/db.ts';
import type { ApprovalFact, InsightTurn } from './insight-facts.ts';
import { cacheRebuildInsight, contextWeightInsight } from './insights-cost.ts';
import { approvalWaitInsight, effortInsight, failureLoopInsight } from './insights-habits.ts';
import { roundTo } from './tally.ts';

const STATE_ORDER: Record<Insight['state'], number> = { found: 0, clear: 1, not_enough_data: 2 };

export function rankInsights(insights: readonly Insight[]): Insight[] {
  return [...insights].sort(
    (a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || (b.usd ?? 0) - (a.usd ?? 0),
  );
}

export function buildInsights(
  turns: readonly InsightTurn[],
  cards: readonly ApprovalFact[],
): { totalUsd: number; insights: Insight[] } {
  const totalUsd = roundTo(
    turns.reduce((sum, turn) => sum + turn.costUsd, 0),
    6,
  );
  return {
    totalUsd,
    insights: rankInsights([
      cacheRebuildInsight(turns, totalUsd),
      contextWeightInsight(turns, totalUsd),
      effortInsight(turns, totalUsd),
      failureLoopInsight(turns, totalUsd),
      approvalWaitInsight(cards),
    ]),
  };
}

export async function insightsReport(
  db: Queryable,
  workspaceId: string,
  window: AnalyticsWindow,
): Promise<AnalyticsInsights> {
  const [turns, cards] = await Promise.all([
    insightTurns(db, workspaceId, window),
    approvalFacts(db, workspaceId, window),
  ]);
  return { window, ...buildInsights(turns, cards) };
}
