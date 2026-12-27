import {
  ANALYTICS_SMALL_N,
  type DelegationRoute,
  type PlanUsage,
  type WorkerEfficiency,
} from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { workerEfficiency } from '../persistence/worker-efficiency.ts';
import { resolveWindow } from '../analytics/window.ts';
import { planUsage } from '../usage/plan-limits.ts';
import { checkpointReason } from '../usage/checkpoint.ts';
import { compatibleWorker, type PlanFacts, type PlanPiece } from './plan.ts';

type Purpose = DelegationRoute['purpose'];
const defaults = { light: 'check', medium: 'implementation', heavy: 'design' } as const;

function pressure(plans: PlanUsage[], provider: string, model: string, now: number) {
  const windows =
    plans
      .find((p) => p.provider === provider)
      ?.windows.filter((w) => {
        if (
          Date.parse(w.resetsAt) <= now ||
          (!w.limited && now - Date.parse(w.observedAt) > 15 * 60000)
        )
          return false;
        return (
          w.window === 'five_hour' ||
          w.window === 'seven_day' ||
          (w.window === 'seven_day_opus' && model.includes('opus')) ||
          (w.window === 'seven_day_sonnet' && model.includes('sonnet'))
        );
      }) ?? [];
  const peak = windows.sort(
    (a, b) => Number(b.limited) - Number(a.limited) || b.usedPercent - a.usedPercent,
  )[0];
  if (!peak) return null;
  return {
    used: peak.usedPercent,
    full: peak.limited || peak.usedPercent >= 100,
    near: !!checkpointReason(windows, now),
  };
}
function metric(value: number | null, values: (number | null)[]) {
  const known = values.filter((n): n is number => n !== null);
  if (value === null || known.length !== values.length || known.length < 2) return 0.5;
  const max = Math.max(...known),
    min = Math.min(...known);
  return max === min ? 0.5 : 0.5 + (max + min - 2 * value) / (2 * (max + min));
}
function purposeOf(p: PlanPiece): Purpose {
  return p.purpose ?? defaults[p.tier ?? 'medium'];
}
function eligible(piece: PlanPiece, facts: PlanFacts) {
  return (
    piece.tier &&
    !piece.agent &&
    piece.model === undefined &&
    !piece.suggestion &&
    !piece.mode &&
    !piece.effort &&
    ['claude', 'codex'].includes(facts.parent.provider)
  );
}

export function chooseWorkers(
  pieces: PlanPiece[],
  facts: PlanFacts,
  plans: PlanUsage[],
  stats: WorkerEfficiency[],
  now: number,
) {
  const assigned = new Map<string, number>();
  return pieces.map((piece): PlanPiece => {
    const tier = piece.tier;
    if (!tier) return piece;
    const purpose = purposeOf(piece);
    if (!eligible(piece, facts))
      return {
        ...piece,
        routing: {
          tier,
          purpose,
          automatic: false,
          reason: 'Provider or settings specified in the thread plan.',
        },
      };
    const options = facts.agents.flatMap((agent) => {
      if (!['claude', 'codex'].includes(agent.id)) return [];
      const slot = agent.tiers?.find((s) => s.tier === tier);
      if (!slot?.model || !compatibleWorker(facts.parent, agent, piece)) return [];
      const model = slot.model;
      const usage = pressure(plans, agent.id, model.id, now);
      const history = stats.find(
        (s) =>
          s.provider === agent.id &&
          s.model === model.id &&
          s.purpose === purpose &&
          s.tier === tier,
      );
      const enough = history && history.timed >= ANALYTICS_SMALL_N;
      return [
        {
          id: agent.id,
          model,
          usage,
          history,
          time: enough ? history.meanMs : null,
          cost: history && history.priced >= ANALYTICS_SMALL_N ? history.meanUsd : null,
          chosen: !!slot.chosen,
        },
      ];
    });
    if (!options.length)
      return {
        ...piece,
        routing: {
          tier,
          purpose,
          automatic: true,
          reason: 'No eligible tier model. Inherited the lead’s model.',
        },
      };
    const ranked = options
      .map((o) => {
        const { history: h, usage: u } = o;
        const quality = h && h.rated >= ANALYTICS_SMALL_N ? (h.passed + 2) / (h.rated + 4) : 0.5;
        const fit = purpose === 'review' && o.id !== facts.parent.provider ? 1 : 0.5;
        const available = u?.near ? 0 : 0.5;
        const score =
          35 * quality +
          25 * fit +
          20 * available +
          10 *
            metric(
              o.time,
              options.map((x) => x.time),
            ) +
          10 *
            metric(
              o.cost,
              options.map((x) => x.cost),
            );
        return { ...o, score };
      })
      .sort(
        (a, b) =>
          Number(!!a.usage?.full) - Number(!!b.usage?.full) ||
          b.score - a.score ||
          (assigned.get(a.id) ?? 0) - (assigned.get(b.id) ?? 0) ||
          Number(b.id === facts.parent.provider) - Number(a.id === facts.parent.provider),
      );
    const best = ranked[0]!;
    const other = ranked[1];
    assigned.set(best.id, (assigned.get(best.id) ?? 0) + 1);
    const why = [best.chosen ? 'Saved tier choice.' : 'Suggested tier model.'];
    if (!other) why.push('Only eligible provider for this tier.');
    else if (other.usage?.near && !best.usage?.near)
      why.push(other.id + ' is near or at its reported limit.');
    else if (purpose === 'review' && best.id !== facts.parent.provider)
      why.push('Independent review from another provider.');
    else if (best.score === other.score)
      why.push(
        best.id === facts.parent.provider
          ? 'Kept the lead provider.'
          : 'Shared equally ranked work across providers.',
      );
    else why.push('Compared recent outcomes, duration and reported cost where available.');
    const h = best.history;
    if (h && h.rated >= ANALYTICS_SMALL_N)
      why.push(h.passed + ' of ' + h.rated + ' rated tasks successful in 30 days.');
    if (best.usage?.full) why.push('Provider reported a limit.');
    else if (best.usage)
      why.push(Math.max(0, Math.round(100 - best.usage.used)) + '% remaining at assignment.');
    return {
      ...piece,
      agent: best.id,
      routing: { tier, purpose, automatic: true, reason: why.join(' ') },
    };
  });
}
export async function routeThreads(
  db: Queryable,
  workspaceId: string,
  pieces: PlanPiece[],
  facts: PlanFacts,
) {
  const now = new Date();
  if (!pieces.some((p) => eligible(p, facts)))
    return chooseWorkers(pieces, facts, [], [], now.getTime());
  const [plans, stats] = await Promise.all([
    planUsage(db, workspaceId, now),
    workerEfficiency(db, workspaceId, resolveWindow({ range: '30d' }, 'UTC', now)!),
  ]);
  return chooseWorkers(pieces, facts, plans, stats, now.getTime());
}
