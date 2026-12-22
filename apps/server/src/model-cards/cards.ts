import {
  retirementState,
  vendorCardsFileSchema,
  type ModelCard,
  type RetirementState,
  type ModelTier,
  type ProviderCard,
} from '@spark-outpost/contracts';
import vendorJson from './vendor-cards.json' with { type: 'json' };

export const VENDOR_CARDS = vendorCardsFileSchema.parse(vendorJson);

export const TIER_RANK: Readonly<Record<ModelTier, number>> = {
  small: 0,
  mid: 1,
  top: 2,
  frontier: 3,
};
export const FRONTIER_RANK = TIER_RANK.frontier;

export const DAY_MS = 86_400_000;

export function utcDayStart(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

export interface CardModel {
  id: string;
  label?: string | null;
}

export function bareId(id: string): string {
  return id.replace(/\[[^\]]*\]$/, '');
}

export function cardFor(
  model: CardModel,
  provider: string | null = null,
  cards: readonly ModelCard[] = VENDOR_CARDS.cards,
): ModelCard | null {
  const pool = provider ? cards.filter((card) => card.provider === provider) : cards;
  const label = model.label?.trim() ?? '';
  if (label) {
    const byLabel = pool.find((card) => card.match.labels.includes(label));
    if (byLabel) return byLabel;
  }
  const byId = pool.find(
    (card) => card.match.ids.includes(model.id) || card.match.ids.includes(bareId(model.id)),
  );
  if (!byId) return null;
  if (label && !byId.match.labels.includes(label)) return null;
  return byId;
}

export function aliasFamily(
  id: string,
  provider: string,
  cards: readonly ModelCard[] = VENDOR_CARDS.cards,
): ModelCard[] {
  const alias = bareId(id).toLowerCase();
  return cards.filter(
    (card) => card.provider === provider && card.id.split(/[^a-z0-9]+/).includes(alias),
  );
}

export function cardById(id: string): ModelCard | null {
  return VENDOR_CARDS.cards.find((card) => card.id === id) ?? null;
}

export function providerCard(provider: string): ProviderCard | null {
  return VENDOR_CARDS.providers.find((card) => card.provider === provider) ?? null;
}

export function cardRetiring(card: ModelCard, now: Date = new Date()): boolean {
  return retirementState(card, now) !== null;
}

export function cardRetired(card: ModelCard, now: Date = new Date()): boolean {
  return retirementState(card, now) === 'retired';
}

export interface Retirement {
  state: RetirementState;
  on: string | null;
}

interface LifecycleModel extends CardModel {
  retiresNotBefore?: string | null | undefined;
  retired?: boolean | undefined;
  legacy?: string | undefined;
}

export function retirementOf(
  model: LifecycleModel,
  provider: string | null = null,
  now: Date = new Date(),
): Retirement | null {
  if (model.retiresNotBefore !== undefined || model.retired) {
    const own = retirementState(model, now);
    return own ? { state: own, on: model.retiresNotBefore ?? null } : null;
  }
  const card = cardFor(model, provider);
  const state = card ? retirementState(card, now) : null;
  return card && state ? { state, on: card.retiresNotBefore } : null;
}

export function retirementText(retirement: Retirement, verb: 'retiring' | 'retires'): string {
  if (retirement.state === 'retired') {
    return retirement.on ? `retired on ${retirement.on}` : 'retired';
  }
  return `${verb} on ${retirement.on}`;
}

export function usableDefault(
  provider: string,
  model: string | null,
  now: Date = new Date(),
): string | null {
  return model !== null && retirementOf({ id: model }, provider, now) !== null ? null : model;
}

export function effortKeepsCache(model: CardModel, provider: string | null = null): boolean {
  return cardFor(model, provider)?.reasoning.effortKeepsCache === true;
}

export function isFrontier(model: CardModel, provider: string | null = null): boolean {
  return cardFor(model, provider)?.tier === 'frontier';
}

const VENDOR_PREFIX = /^Claude (?=\S)/;

function withoutVendor(model: CardModel): CardModel {
  return { id: model.id, label: model.label?.replace(VENDOR_PREFIX, '') ?? null };
}

export function firstOffered<T extends CardModel>(
  cardIds: readonly string[],
  offered: readonly T[],
  provider: string,
): T | null {
  for (const id of cardIds) {
    const model = offered.find((option) => cardFor(withoutVendor(option), provider)?.id === id);
    if (model) return model;
  }
  return null;
}

export function effectiveDefaultModel(
  provider: string,
  models: readonly LifecycleModel[],
  adapterDefault: string | null,
  now: Date = new Date(),
): string | null {
  const current = models.filter((model) => !model.legacy);
  const everyday = firstOffered(
    providerCard(provider)?.everydayModels ?? [],
    current.filter((model) => retirementOf(model, provider, now) === null),
    provider,
  );
  if (everyday) return everyday.id;
  if (adapterDefault === null) return null;
  const fallback = models.find((model) => model.id === adapterDefault);
  const retiring =
    fallback?.legacy !== undefined ||
    retirementOf(fallback ?? { id: adapterDefault }, provider, now) !== null;
  if (!retiring && (!fallback || !isFrontier(fallback, provider))) return adapterDefault;
  const usable = current
    .map((model) => ({ model, card: cardFor(model, provider) }))
    .filter(
      ({ model, card }) =>
        card !== null && card.tier !== 'frontier' && retirementOf(model, provider, now) === null,
    )
    .sort((a, b) => TIER_RANK[b.card!.tier] - TIER_RANK[a.card!.tier]);
  if (usable[0]) return usable[0].model.id;
  if (!retiring || models.length === 0) return adapterDefault;
  const kept = current.length > 0 ? current : models;
  return kept.find((model) => retirementOf(model, provider, now) === null)?.id ?? null;
}

export function offeredPin(
  provider: string,
  pinned: string,
  models: readonly { id: string }[],
): string | null {
  if (models.some((model) => model.id === pinned)) return pinned;
  const card = cardFor({ id: pinned }, provider);
  if (!card) return null;
  return models.find((model) => cardFor({ id: model.id }, provider)?.id === card.id)?.id ?? null;
}
