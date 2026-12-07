import type {
  ApprovalWaitInsight,
  CacheRebuildInsight,
  ContextWeightInsight,
  EffortInsight,
  FailureLoopInsight,
  Insight,
  InsightId,
} from '@spark-outpost/contracts';
import { formatDuration } from '../audit/audit-model.ts';
import { formatTokens } from '../chat/composer/model-options.ts';
import { plural, ratePercent, usd } from './analytics-model.ts';

export interface InsightText {
  title: string;
  headline: string;
  details: string[];
  action: string | null;
  note: string | null;
  how: string;
}

const TITLES: Record<InsightId, string> = {
  cache_rebuilds: 'Prompt cache rebuilds',
  context_weight: 'Heavy context',
  effort: 'Effort level',
  failure_loops: 'Stuck loops',
  approval_waits: 'Approval cards',
};

const SAMPLE_NOUNS: Record<InsightId, string> = {
  cache_rebuilds: 'turns that follow another turn with a cache record',
  context_weight: 'turns that reported their context',
  effort: 'turns at each of two effort levels of one model',
  failure_loops: 'turns',
  approval_waits: 'cards you answered',
};

const HOW: Record<InsightId, string> = {
  cache_rebuilds:
    'A turn counts when its first request wrote at least half of the chat’s previous context to the prompt cache again. The cost is those tokens at the cache-write price on the model card, so it is an estimate and not a bill. For an agent that reports no cache detail (Codex, a custom endpoint), a turn counts when it started after a pause longer than the provider keeps a cache (30 minutes is assumed for Codex, 1 hour otherwise) and its uncached input was at least the chat’s previous context; its cost is that context at the gap between the input and cached-input price.',
  context_weight:
    'Uses the context each turn reported when it ended. The cost is what those turns cost in total, not a saving. The 60% line is Spark’s own choice.',
  effort:
    'Compares your own past turns on one model at its two highest effort levels with enough turns. A turn had trouble when you rated it bad, reverted it or corrected it in the next message. Harder tasks may have gone to the higher effort, so read this as a hint and not as proof.',
  failure_loops:
    'A turn counts when it failed, was reverted, or the next message read as a correction or the same request again. Failures from a rate limit, a usage limit, a sign-in or an overloaded provider are left out. The cost is what the third and later turns of each run of trouble cost.',
  approval_waits:
    'Counts the cards you answered yourself in this range. The wait runs from when a card appeared to your answer, so it includes time you were away.',
};

export function waitText(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return formatDuration(ms);
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)}h ${rest}m` : `${Math.floor(minutes / 60)}h`;
}

function listed(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

function cacheText(insight: CacheRebuildInsight) {
  const { rebuilds, tokens, afterIdle, afterModelChange, other, unpriced, fromTurnTotals } =
    insight.evidence;
  if (insight.state === 'clear') {
    return {
      headline: 'No turn in this range rebuilt the prompt cache.',
      details: [],
      action: null,
    };
  }
  const causes = [
    afterIdle > 0 ? `${afterIdle} after a pause longer than the cache is kept` : '',
    afterModelChange > 0 ? `${afterModelChange} after a model change` : '',
    other > 0 ? `${other} for another reason` : '',
  ].filter(Boolean);
  const details = [`Of these, ${listed(causes)}.`];
  if (insight.usd !== null) details.push(`Writing it again cost about ${usd(insight.usd)}.`);
  if (unpriced > 0) details.push(`${plural(unpriced, 'rebuild')} could not be priced.`);
  if (fromTurnTotals > 0) {
    details.push(
      `${plural(fromTurnTotals, 'rebuild')} came from turn totals, for an agent that reports no cache detail.`,
    );
  }
  return {
    headline: `${plural(rebuilds, 'turn')} rebuilt the prompt cache, writing ${formatTokens(tokens)} tokens again.`,
    details,
    action:
      'Send the follow-up before the cache expires, or compact the chat before a long break so less is written again. Changing the model in the middle of a chat rebuilds the cache too.',
  };
}

function contextText(insight: ContextWeightInsight) {
  const { heavyTurns, threshold } = insight.evidence;
  const line = ratePercent(threshold);
  const counted = `${heavyTurns.toLocaleString()} of ${plural(insight.sample, 'turn')}`;
  if (insight.state === 'clear') {
    return {
      headline: `Few turns ended with the context over ${line} full (${counted}).`,
      details: [],
      action: null,
    };
  }
  return {
    headline: `${counted} ended with the context over ${line} full.`,
    details: [`Those turns cost ${usd(insight.usd)}.`],
    action:
      'Start a new chat for a new task, or compact at a natural break. Every request in a full chat sends the whole context again.',
  };
}

function effortText(insight: EffortInsight) {
  const pair = insight.evidence;
  if (!pair) return { headline: '', details: [], action: null };
  const trouble = `Needed a fix, a revert or got a bad rating: ${ratePercent(pair.lowerTroubleRate)} of ${plural(pair.lowerTurns, 'turn')} at ${pair.lower}, ${ratePercent(pair.higherTroubleRate)} of ${plural(pair.higherTurns, 'turn')} at ${pair.higher}.`;
  const cost = `${usd(pair.lowerMeanUsd)} a turn at ${pair.lower} against ${usd(pair.higherMeanUsd)} at ${pair.higher}`;
  if (insight.state === 'clear') {
    return {
      headline: `On ${pair.modelLabel}, ${pair.lower} did not hold up against ${pair.higher}, so the higher effort looks earned.`,
      details: [trouble, `Cost: ${cost}.`],
      action: null,
    };
  }
  return {
    headline: `On ${pair.modelLabel}, turns at ${pair.lower} went about as well as turns at ${pair.higher} and cost less: ${cost}.`,
    details: [
      trouble,
      `If the ${pair.higher} turns had cost what ${pair.lower} turns did, that is about ${usd(insight.usd)} less.`,
    ],
    action: `Try ${pair.lower} for everyday work on this model and keep ${pair.higher} for hard tasks.`,
  };
}

function loopText(insight: FailureLoopInsight) {
  const { loops, turns, length } = insight.evidence;
  if (insight.state === 'clear') {
    return {
      headline: `No chat had ${length} troubled turns in a row.`,
      details: [],
      action: null,
    };
  }
  return {
    headline: `${plural(loops, 'stretch', 'stretches')} of ${length} or more turns in a row in one chat failed, were corrected, asked again or reverted (${plural(turns, 'turn')} in all).`,
    details: [`The turns after the second try cost ${usd(insight.usd)}.`],
    action:
      'After two tries that miss, start a new chat and put what you learned in the first message. A long thread of corrections keeps the failed attempts in the context.',
  };
}

function approvalText(insight: ApprovalWaitInsight) {
  const { cards, allowed, medianWaitMs, totalWaitMs } = insight.evidence;
  const waits =
    medianWaitMs === null
      ? []
      : [
          `Half were answered within ${waitText(medianWaitMs)}; the waits add up to ${waitText(totalWaitMs)}.`,
        ];
  if (insight.state === 'clear') {
    return {
      headline: `You answered ${plural(cards, 'card')} and denied ${(cards - allowed).toLocaleString()}, so the cards are doing work.`,
      details: waits,
      action: null,
    };
  }
  return {
    headline: `You answered ${plural(cards, 'card')} and allowed ${allowed.toLocaleString()} of them.`,
    details: waits,
    action: null,
    note: 'What asks first follows each chat’s agent mode and your Spark rules. That choice stays yours: nothing here changes a mode, a rule or an allow list.',
  };
}

function bodyOf(insight: Insight) {
  switch (insight.id) {
    case 'cache_rebuilds':
      return cacheText(insight);
    case 'context_weight':
      return contextText(insight);
    case 'effort':
      return effortText(insight);
    case 'failure_loops':
      return loopText(insight);
    case 'approval_waits':
      return approvalText(insight);
  }
}

export function insightText(insight: Insight): InsightText {
  const base = { title: TITLES[insight.id], how: HOW[insight.id], note: null };
  if (insight.state === 'not_enough_data') {
    return {
      ...base,
      headline: `Needs ${insight.minSample} ${SAMPLE_NOUNS[insight.id]}. This range has ${insight.sample.toLocaleString()}.`,
      details: [],
      action: null,
    };
  }
  return { ...base, ...bodyOf(insight) };
}

export function insightsSummary(insights: readonly Insight[]): string {
  const found = insights.filter((insight) => insight.state === 'found').length;
  const waiting = insights.filter((insight) => insight.state === 'not_enough_data').length;
  if (found === 0 && waiting === insights.length) {
    return 'There is not enough history in this range yet. Rows fill in as you work.';
  }
  const lead =
    found === 0 ? 'Nothing stands out in this range.' : `${plural(found, 'row')} worth a look.`;
  if (waiting === 0) return lead;
  return `${lead} ${plural(waiting, 'row')} still ${waiting === 1 ? 'needs' : 'need'} more history.`;
}
