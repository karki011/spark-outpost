import {
  DELEGATION_TIERS,
  shortModelLabel,
  type DelegationModel,
  type DelegationTier,
  type ProviderDelegation,
} from '@spark-outpost/contracts';
import { modelTier } from '../model-access/tiers.ts';
import { TIER_RANK } from '../model-cards/cards.ts';
import type { AddedModels } from '../persistence/added-models.ts';
import { cardFor, retirementOf } from '../model-cards/cards.ts';

export interface OfferedModel {
  id: string;
  label: string;
  legacy?: string | undefined;
}

export type TierChoices = Partial<Record<DelegationTier, string>>;

export interface SpawnModel {
  tier: DelegationTier;
  label: string;
  name: string;
  id: string;
  chosen: boolean;
}

const AGENT_DEFAULT_MODEL = 'default';
const CLAUDE_ALIASES = ['haiku', 'sonnet', 'opus', 'fable'] as const;
const CARD_RANK_OF: Readonly<Record<DelegationTier, number>> = { light: 0, medium: 1, heavy: 2 };

export function spawnName(provider: string, modelId: string): string | null {
  if (provider === 'codex') return modelId;
  if (provider !== 'claude') return null;
  const alias = modelId.replace(/\[[^\]]*\]$/, '').toLowerCase();
  return CLAUDE_ALIASES.find((known) => known === alias) ?? null;
}

function selectable(provider: string, models: readonly OfferedModel[], now: Date): OfferedModel[] {
  const seen = new Set<string>();
  return models.filter((model) => {
    if (model.id === AGENT_DEFAULT_MODEL) return false;
    if (retirementOf(model, provider, now) !== null) return false;
    const name = spawnName(provider, model.id);
    if (name === null || seen.has(name)) return false;
    seen.add(name);
    return true;
  });
}

function shown(provider: string, model: OfferedModel): DelegationModel {
  const card = cardFor(model, provider);
  const label = card?.label ?? shortModelLabel(model.label);
  return { id: model.id, label: label || model.id, cardId: card?.id ?? null };
}

export function providerDelegation(
  provider: string,
  models: readonly OfferedModel[],
  choices: TierChoices,
  now: Date,
  added: AddedModels = new Map(),
): ProviderDelegation {
  const options = selectable(provider, models, now);
  const rankOf = (model: OfferedModel) => {
    const tier = added.get(model.id)?.tier;
    return tier ? TIER_RANK[tier] : modelTier(model, provider);
  };
  const slots = DELEGATION_TIERS.map((tier) => {
    const suggested =
      options.find((model) => !model.legacy && rankOf(model) === CARD_RANK_OF[tier]) ?? null;
    const chosen = options.find((model) => model.id === choices[tier]) ?? null;
    const model = chosen ?? suggested;
    return {
      tier,
      chosen: chosen?.id ?? null,
      suggested: suggested?.id ?? null,
      model: model ? shown(provider, model) : null,
    };
  });
  return { slots, options: options.map((model) => shown(provider, model)) };
}

export function spawnModels(provider: string, delegation: ProviderDelegation): SpawnModel[] {
  return delegation.slots.flatMap((slot) => {
    const name = slot.model ? spawnName(provider, slot.model.id) : null;
    return slot.model && name
      ? [
          {
            tier: slot.tier,
            label: slot.model.label,
            name,
            id: slot.model.id,
            chosen: slot.chosen !== null,
          },
        ]
      : [];
  });
}
