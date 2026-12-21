import type { ThreadReviewer } from '@spark-outpost/contracts';
import { cardFor, cardRetired, providerCard, TIER_RANK } from '../../model-cards/cards.ts';

export const NO_REVIEWER = 'No other model is connected';
export const REPORTED_BLOCKED = 'The thread reported blocked';

const STRONG_RANK = TIER_RANK.top;

export interface ReviewerModel {
  provider: string;
  model: string;
  label: string;
}

interface OptionModel {
  id: string;
  label: string;
  card: string | null;
  rank: number | null;
}

export interface ReviewerOption {
  provider: string;
  reviews: boolean;
  models: readonly OptionModel[];
}

export interface ThreadModel {
  provider: string;
  model: string | null;
}

interface ThreadCard {
  id: string;
  rank: number;
}

function threadCardOf(thread: ThreadModel, offered: OptionModel | null): ThreadCard | null {
  if (offered?.card) return { id: offered.card, rank: offered.rank ?? -1 };
  const own = thread.model ? cardFor({ id: thread.model }, thread.provider) : null;
  return own ? { id: own.id, rank: TIER_RANK[own.tier] } : null;
}

interface AgentModels {
  id: string;
  models: readonly { id: string; label: string }[];
}

export function reviewerOptions(
  agents: readonly AgentModels[],
  now = new Date(),
): ReviewerOption[] {
  return agents.map((agent) => ({
    provider: agent.id,
    reviews: providerCard(agent.id)?.review === 'yes',
    models: agent.models.flatMap((model) => {
      const card = cardFor(model, agent.id);
      if (card && cardRetired(card, now)) return [];
      return [
        {
          id: model.id,
          label: model.label,
          card: card?.id ?? null,
          rank: card ? TIER_RANK[card.tier] : null,
        },
      ];
    }),
  }));
}

function sameModel(
  thread: ThreadModel,
  provider: string,
  model: OptionModel,
  threadCard: string | null,
) {
  if (thread.provider !== provider || thread.model === null) return false;
  return model.id === thread.model || (threadCard !== null && model.card === threadCard);
}

function chosenModel(chosen: ThreadReviewer | null, options: readonly ReviewerOption[]) {
  if (!chosen) return null;
  const option = options.find((entry) => entry.provider === chosen.provider);
  const model = option?.models.find((entry) => entry.id === chosen.model);
  return option && model ? { provider: option.provider, model } : null;
}

function strongest(candidates: { provider: string; model: OptionModel }[]) {
  return candidates.reduce<{ provider: string; model: OptionModel } | null>(
    (best, next) =>
      best === null || (next.model.rank ?? -1) > (best.model.rank ?? -1) ? next : best,
    null,
  );
}

function asReviewer(found: { provider: string; model: OptionModel } | null): ReviewerModel | null {
  return found
    ? { provider: found.provider, model: found.model.id, label: found.model.label }
    : null;
}

export function reviewerFor(
  thread: ThreadModel,
  options: readonly ReviewerOption[],
  chosen: ThreadReviewer | null,
): ReviewerModel | null {
  const threadOption = options.find((option) => option.provider === thread.provider);
  const threadModel = threadOption?.models.find((model) => model.id === thread.model) ?? null;
  const card = threadCardOf(thread, threadModel);
  const threadCard = card?.id ?? null;
  const picked = chosenModel(chosen, options);
  if (picked && !sameModel(thread, picked.provider, picked.model, threadCard))
    return asReviewer(picked);
  const otherProviders = options
    .filter((option) => option.provider !== thread.provider && option.reviews)
    .flatMap((option) => option.models.map((model) => ({ provider: option.provider, model })))
    .filter((entry) => (entry.model.rank ?? -1) >= STRONG_RANK);
  const across = strongest(otherProviders);
  if (across) return asReviewer(across);
  if (thread.model === null || !threadOption) return null;
  const threadRank = card?.rank ?? -1;
  const sameProvider = threadOption.models
    .filter((model) => !sameModel(thread, thread.provider, model, threadCard))
    .map((model) => ({ provider: thread.provider, model }));
  const higher = strongest(sameProvider.filter((entry) => (entry.model.rank ?? -1) > threadRank));
  return asReviewer(higher ?? strongest(sameProvider));
}

export interface CheckFacts {
  enabled: boolean;
  turnSucceeded: boolean;
  changedCode: boolean;
  blocked: boolean;
  reviewer: ReviewerModel | null;
}

export type CheckPlan =
  { action: 'check'; reviewer: ReviewerModel } | { action: 'skip'; reason: string | null };

export function checkPlanFor(facts: CheckFacts): CheckPlan {
  if (!facts.enabled || !facts.turnSucceeded || !facts.changedCode) {
    return { action: 'skip', reason: null };
  }
  if (facts.blocked) return { action: 'skip', reason: REPORTED_BLOCKED };
  if (!facts.reviewer) return { action: 'skip', reason: NO_REVIEWER };
  return { action: 'check', reviewer: facts.reviewer };
}
