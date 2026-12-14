import {
  INSIGHT_MIN_TURNS,
  type MemoryImpact,
  type AnalyticsWindow,
} from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import {
  impactSummary,
  impactTurns,
  type ImpactFilters,
  type ImpactTurn,
} from '../persistence/memory-impact.ts';
import { streaks } from './insights-habits.ts';
import { groupBy, mean } from './tally.ts';
import { addDays, daysBetween, localDate } from './window.ts';

function period(window: AnalyticsWindow, rows: ImpactTurn[]) {
  const tracked = rows.filter((row) => row.tracked);
  const segments = groupBy(rows, (row) => row.conversationId + '/' + row.segment);
  function average(key: 'duration' | 'usd' | 'context') {
    const values = rows
      .map((row) => row[key])
      .filter((value): value is number => value !== null && value >= 0);
    return values.length >= INSIGHT_MIN_TURNS ? mean(values) : null;
  }
  return {
    from: window.from,
    to: window.to,
    turns: rows.length,
    observed: rows.filter((row) => row.delivery !== null).length,
    withMemory: rows.filter((row) => row.delivery?.chars).length,
    correctionRate:
      tracked.length >= INSIGHT_MIN_TURNS
        ? tracked.filter((row) => row.corrected).length / tracked.length
        : null,
    loopRate:
      rows.length >= INSIGHT_MIN_TURNS
        ? [...segments.values()].flatMap(streaks).flat().length / rows.length
        : null,
    meanUsd: average('usd'),
    meanDurationMs: average('duration'),
    meanContext: average('context'),
  };
}

export async function memoryImpact(
  db: Queryable,
  workspaceId: string,
  window: AnalyticsWindow,
  filters: ImpactFilters,
): Promise<MemoryImpact> {
  const summary = await impactSummary(db, workspaceId, window, filters);
  const { firstDay } = summary;
  const today = localDate(new Date(), window.timeZone);
  const to = window.to > today ? today : window.to;
  if (!firstDay || firstDay > to || window.from > to)
    return { ...summary, before: null, after: null, examples: [] };
  const from = firstDay > window.from ? firstDay : window.from;
  const days = daysBetween(from, to);
  const after = { ...window, days, from, to };
  const before = { ...window, days, from: addDays(firstDay, -days), to: addDays(firstDay, -1) };
  const [prior, current] = await Promise.all([
    impactTurns(db, workspaceId, before, filters),
    impactTurns(db, workspaceId, after, filters),
  ]);
  const examples: MemoryImpact['examples'] = [];
  for (let i = current.length - 1; i >= 0 && examples.length < 5; i--) {
    const { conversationId, title, provider, at, delivery } = current[i]!;
    if (!delivery?.chars) continue;
    const { aboutMe, spark, learned, camp, chars, campKinds } = delivery;
    examples.push({
      conversationId,
      title,
      provider,
      at: at.toISOString(),
      aboutMe,
      spark,
      learned,
      camp,
      chars,
      campKinds,
    });
  }
  return { ...summary, before: period(before, prior), after: period(after, current), examples };
}
