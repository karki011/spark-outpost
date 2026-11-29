import {
  type DelegationModel,
  type DelegationSlot,
  type DelegationTier,
  type DelegationTierUpdate,
  type ProviderCardsView,
  type ProviderDelegation,
} from '@spark-outpost/contracts';

export const SUGGESTED = '';
export const CHAT_MODEL = 'Chat’s model';

function labelOf(id: string, options: readonly DelegationModel[]): string {
  return options.find((option) => option.id === id)?.label ?? id;
}

function fallbackLabel(slot: DelegationSlot, options: readonly DelegationModel[]): string {
  return slot.suggested === null ? CHAT_MODEL : `Suggested: ${labelOf(slot.suggested, options)}`;
}

export function slotChoices(
  slot: DelegationSlot,
  options: readonly DelegationModel[],
): DelegationModel[] {
  return [{ id: SUGGESTED, label: fallbackLabel(slot, options), cardId: null }, ...options];
}

export function slotValue(slot: DelegationSlot): string {
  return slot.chosen ?? SUGGESTED;
}

export function slotText(slot: DelegationSlot, options: readonly DelegationModel[]): string {
  return slot.chosen === null ? fallbackLabel(slot, options) : labelOf(slot.chosen, options);
}

export function updateFor(tier: DelegationTier, value: string): DelegationTierUpdate {
  return { tier, model: value === SUGGESTED ? null : value };
}

export function resetUpdates(delegation: ProviderDelegation): DelegationTierUpdate[] {
  return delegation.slots
    .filter((slot) => slot.chosen !== null)
    .map((slot) => ({ tier: slot.tier, model: null }));
}

export function withUpdates(
  delegation: ProviderDelegation,
  updates: readonly DelegationTierUpdate[],
): ProviderDelegation {
  const slots = delegation.slots.map((slot) => {
    const update = updates.find((entry) => entry.tier === slot.tier);
    return update ? { ...slot, chosen: update.model } : slot;
  });
  return { ...delegation, slots };
}

export function slotsByCard(
  view: Pick<ProviderCardsView, 'delegation'>,
): Map<string, DelegationTier[]> {
  const filled = new Map<string, DelegationTier[]>();
  for (const slot of view.delegation.slots) {
    const cardId = slot.model?.cardId;
    if (cardId) filled.set(cardId, [...(filled.get(cardId) ?? []), slot.tier]);
  }
  return filled;
}

export function slotsByAddedModel(
  view: Pick<ProviderCardsView, 'delegation'>,
): Map<string, DelegationTier[]> {
  const filled = new Map<string, DelegationTier[]>();
  for (const slot of view.delegation.slots) {
    const model = slot.model;
    if (model && model.cardId === null) {
      filled.set(model.id, [...(filled.get(model.id) ?? []), slot.tier]);
    }
  }
  return filled;
}
