import {
  INSIGHT_LOOP_LENGTH,
  INSIGHT_MIN_CARDS,
  INSIGHT_MIN_TURNS,
  type ApprovalWaitInsight,
  type EffortComparison,
  type EffortInsight,
  type FailureLoopInsight,
} from '@spark-outpost/contracts';
import { classifyFailure } from '../agents/acp/provider-failures.ts';
import { cardFor } from '../model-cards/cards.ts';
import {
  byChat,
  shareOf,
  topChats,
  type ApprovalFact,
  type ChatHit,
  type InsightTurn,
} from './insight-facts.ts';
import { groupBy, mean, quantile, roundTo } from './tally.ts';

const TROUBLE_MARGIN = 0.05;
const ALLOWED_SHARE = 0.9;

type EffortsFor = (provider: string, model: string) => readonly string[];

const cardEfforts: EffortsFor = (provider, model) =>
  cardFor({ id: model }, provider)?.reasoning.efforts ?? [];

const troubled = (turn: InsightTurn) => turn.bad || turn.reverted || turn.corrected;

function troubleRate(turns: readonly InsightTurn[]): number {
  return roundTo(turns.filter(troubled).length / turns.length);
}

interface EffortPair {
  comparison: EffortComparison;
  higher: InsightTurn[];
  savingUsd: number;
  lowerHolds: boolean;
}

function effortPair(turns: readonly InsightTurn[], efforts: readonly string[]): EffortPair | null {
  const groups = groupBy(turns, (turn) => turn.effort!);
  const usable = efforts.filter((effort) => (groups.get(effort)?.length ?? 0) >= INSIGHT_MIN_TURNS);
  if (usable.length < 2) return null;
  const higher = groups.get(usable.at(-1)!)!;
  const lower = groups.get(usable.at(-2)!)!;
  const higherMean = mean(higher.map((turn) => turn.costUsd))!;
  const lowerMean = mean(lower.map((turn) => turn.costUsd))!;
  const comparison: EffortComparison = {
    modelLabel: higher[0]!.modelLabel,
    higher: usable.at(-1)!,
    lower: usable.at(-2)!,
    higherTurns: higher.length,
    lowerTurns: lower.length,
    higherTroubleRate: troubleRate(higher),
    lowerTroubleRate: troubleRate(lower),
    higherMeanUsd: roundTo(higherMean, 6),
    lowerMeanUsd: roundTo(lowerMean, 6),
  };
  return {
    comparison,
    higher,
    savingUsd: Math.max(0, (higherMean - lowerMean) * higher.length),
    lowerHolds:
      lowerMean < higherMean &&
      comparison.lowerTroubleRate <= comparison.higherTroubleRate + TROUBLE_MARGIN,
  };
}

function secondLargest(turns: readonly InsightTurn[]): number {
  const sizes = [...groupBy(turns, (turn) => turn.effort!).values()].map((group) => group.length);
  return sizes.sort((a, b) => b - a)[1] ?? 0;
}

export function effortInsight(
  turns: readonly InsightTurn[],
  totalUsd: number,
  effortsFor: EffortsFor = cardEfforts,
): EffortInsight {
  const rated = turns.filter((turn) => turn.model !== null && turn.effort !== null);
  const models = [...groupBy(rated, (turn) => `${turn.provider}\n${turn.model}`).values()];
  const pairs = models.flatMap((group) => {
    const pair = effortPair(group, effortsFor(group[0]!.provider, group[0]!.model!));
    return pair ? [pair] : [];
  });
  const base = { id: 'effort' as const, minSample: INSIGHT_MIN_TURNS };
  if (pairs.length === 0) {
    return {
      ...base,
      state: 'not_enough_data',
      sample: Math.max(0, ...models.map(secondLargest)),
      usd: null,
      basis: null,
      share: null,
      chats: [],
      evidence: null,
    };
  }
  const holding = pairs.filter((pair) => pair.lowerHolds);
  const best = (holding.length > 0 ? holding : pairs).reduce((a, b) =>
    b.savingUsd > a.savingUsd ? b : a,
  );
  const found = holding.length > 0;
  const usd = found ? roundTo(best.savingUsd, 6) : null;
  return {
    ...base,
    state: found ? 'found' : 'clear',
    sample: Math.min(best.comparison.higherTurns, best.comparison.lowerTurns),
    usd,
    basis: found ? 'estimated' : null,
    share: shareOf(usd, totalUsd),
    chats: found ? topChats(best.higher.map((turn) => ({ ...turn, usd: turn.costUsd }))) : [],
    evidence: best.comparison,
  };
}

type LoopTurn = Pick<InsightTurn, 'corrected' | 'reAsked' | 'reverted' | 'failed' | 'error'>;

function inLoop(turn: LoopTurn): boolean {
  if (turn.corrected || turn.reAsked || turn.reverted) return true;
  return turn.failed && classifyFailure({ text: turn.error ?? '' }) === null;
}

export function streaks<T extends LoopTurn>(chat: readonly T[]): T[][] {
  const found: T[][] = [];
  let current: T[] = [];
  for (const turn of [...chat, null]) {
    if (turn && inLoop(turn)) {
      current.push(turn);
      continue;
    }
    if (current.length >= INSIGHT_LOOP_LENGTH) found.push(current);
    current = [];
  }
  return found;
}

export function failureLoopInsight(
  turns: readonly InsightTurn[],
  totalUsd: number,
): FailureLoopInsight {
  const loops = byChat(turns).flatMap(streaks);
  const late = loops.flatMap((loop) => loop.slice(INSIGHT_LOOP_LENGTH - 1));
  const usd = roundTo(
    late.reduce((sum, turn) => sum + turn.costUsd, 0),
    6,
  );
  const hits: ChatHit[] = loops.map((loop) => ({
    ...loop[0]!,
    usd: loop.slice(INSIGHT_LOOP_LENGTH - 1).reduce((sum, turn) => sum + turn.costUsd, 0),
  }));
  return {
    id: 'failure_loops',
    state:
      turns.length < INSIGHT_MIN_TURNS ? 'not_enough_data' : loops.length > 0 ? 'found' : 'clear',
    sample: turns.length,
    minSample: INSIGHT_MIN_TURNS,
    usd: loops.length > 0 ? usd : null,
    basis: loops.length > 0 ? 'measured' : null,
    share: loops.length > 0 ? shareOf(usd, totalUsd) : null,
    chats: topChats(hits),
    evidence: {
      loops: loops.length,
      turns: loops.reduce((sum, loop) => sum + loop.length, 0),
      turnsAfterSecond: late.length,
      length: INSIGHT_LOOP_LENGTH,
    },
  };
}

export function approvalWaitInsight(cards: readonly ApprovalFact[]): ApprovalWaitInsight {
  const allowed = cards.filter((card) => card.allowed).length;
  const waits = cards.map((card) => card.waitMs);
  const median = quantile(waits, 0.5);
  const enough = cards.length >= INSIGHT_MIN_CARDS;
  return {
    id: 'approval_waits',
    state: !enough
      ? 'not_enough_data'
      : allowed >= cards.length * ALLOWED_SHARE
        ? 'found'
        : 'clear',
    sample: cards.length,
    minSample: INSIGHT_MIN_CARDS,
    usd: null,
    basis: enough ? 'measured' : null,
    share: null,
    chats: topChats(cards.map((card) => ({ ...card, usd: null }))),
    evidence: {
      cards: cards.length,
      allowed,
      medianWaitMs: median === null ? null : Math.round(median),
      totalWaitMs: Math.round(waits.reduce((sum, wait) => sum + wait, 0)),
    },
  };
}
