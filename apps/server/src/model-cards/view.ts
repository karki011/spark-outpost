import {
  type AgentCliView,
  type ModelOption,
  type ModelCardsResponse,
  type ModelStat,
  type ProviderCardsView,
  type ProviderId,
} from '@spark-outpost/contracts';
import { providerDelegation, type TierChoices } from '../delegation-tiers/slots.ts';
import type { AddedModels } from '../persistence/added-models.ts';
import { cardFor, providerCard, VENDOR_CARDS } from './cards.ts';
import { cardText, staleness, statFor, usableStats } from './card-text.ts';

export interface ProviderSnapshot {
  provider: ProviderId;
  connected: boolean;
  doAvailable: boolean;
  models: readonly ModelOption[];
  defaultModel: string | null;
  tierChoices?: TierChoices;
  modelsCheckedAt?: string | null;
  addedModels?: AddedModels;
  cli?: AgentCliView | null;
}

const AGENT_DEFAULT_MODEL = 'default';

function providerView(
  snapshot: ProviderSnapshot,
  stats: readonly ModelStat[],
  now: Date,
): ProviderCardsView | null {
  const provider = providerCard(snapshot.provider);
  if (!provider) return null;
  const cards = VENDOR_CARDS.cards.filter((card) => card.provider === snapshot.provider);
  const offered = snapshot.models.filter((model) => model.id !== AGENT_DEFAULT_MODEL);
  const offeredCard = (cardId: string) =>
    offered.find((model) => cardFor(model, snapshot.provider)?.id === cardId);
  const recent = usableStats(stats, now);
  const models = cards.map((card) => {
    const model = offeredCard(card.id);
    return {
      card,
      offered: model !== undefined,
      legacy: model?.legacy ?? null,
      fast: model?.fast === true,
      isDefault: model !== undefined && model.id === snapshot.defaultModel,
      staleness: staleness(card, now),
      jevText: cardText(card, statFor(recent, card, null), now),
      stats: stats.filter((stat) => stat.provider === card.provider && stat.model === card.id),
    };
  });
  const added = snapshot.addedModels ?? new Map();
  const uncarded = offered.filter((model) => cardFor(model, snapshot.provider) === null);
  const uncardedModels = uncarded
    .filter((model) => !added.has(model.id))
    .map(({ id, label }) => ({ id, label }));
  const addedModels = uncarded.flatMap(({ id, label }) => {
    const entry = added.get(id);
    return entry ? [{ id, label, tier: entry.tier, note: entry.note }] : [];
  });
  return {
    provider: { ...provider, doMode: snapshot.doAvailable ? 'yes' : 'no' },
    connected: snapshot.connected,
    hasFrontier: cards.some((card) => card.tier === 'frontier'),
    models,
    uncardedModels,
    addedModels,
    modelsCheckedAt: snapshot.modelsCheckedAt ?? null,
    cli: snapshot.cli ?? null,
    delegation: providerDelegation(
      snapshot.provider,
      offered,
      snapshot.tierChoices ?? {},
      now,
      added,
    ),
  };
}

export function modelCardsView(
  snapshots: readonly ProviderSnapshot[],
  stats: readonly ModelStat[],
  now: Date,
): ModelCardsResponse {
  return {
    checkedAt: VENDOR_CARDS.checkedAt,
    providers: snapshots.flatMap((snapshot) => providerView(snapshot, stats, now) ?? []),
    retiringPicks: [],
  };
}
