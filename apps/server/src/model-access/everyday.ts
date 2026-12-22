import {
  AGENT_DEFAULT_MODEL,
  shownModelName,
  type CapabilityOption,
  type ModelRef,
  type ProviderId,
} from '@spark-outpost/contracts';
import { agentDefinitions } from '../agents/acp/agents.ts';
import {
  bareId,
  cardById,
  cardFor,
  firstOffered,
  providerCard,
  retirementOf,
} from '../model-cards/cards.ts';
import { availabilityOf, type StoredAccess } from './access.ts';

function everydayModels(provider: string): readonly string[] {
  return providerCard(provider)?.everydayModels ?? [];
}

export function runsUnlistedEveryday(provider: ProviderId, model: string): boolean {
  return (
    agentDefinitions[provider].resolvesModelNames === true &&
    everydayModels(provider).includes(model)
  );
}

export function keptUnlisted(provider: ProviderId): string[] {
  return everydayModels(provider).filter(
    (id) => runsUnlistedEveryday(provider, id) && retirementOf({ id }, provider) === null,
  );
}

export function everydayFallbacks(
  provider: ProviderId,
  access: StoredAccess | null,
  listed: readonly CapabilityOption[],
): CapabilityOption[] {
  const everyday = everydayModels(provider);
  const kept = keptUnlisted(provider);
  const refused = everyday.findIndex((id) =>
    access?.rejected.some((entry) => cardFor(entry, provider)?.id === id),
  );
  if (refused < 0) return [];
  return everyday
    .slice(refused + 1)
    .filter(
      (id) => kept.includes(id) && !listed.some((model) => cardFor(model, provider)?.id === id),
    )
    .map((id) => ({ id, label: cardById(id)?.label ?? id, description: null }));
}

export type OfferedRef = ModelRef & Pick<CapabilityOption, 'legacy'>;

export function nextEveryday<T extends OfferedRef>(
  provider: string,
  access: StoredAccess | null,
  models: readonly T[],
  rejected: ModelRef,
  now: Date,
): T | null {
  const everyday = everydayModels(provider);
  const place = everyday.indexOf(cardFor(rejected, provider)?.id ?? '');
  if (place < 0) return null;
  const usable = models.filter(
    (model) =>
      model.id !== rejected.id &&
      availabilityOf(access, model.id) !== 'unusable' &&
      !model.legacy &&
      retirementOf(model, provider, now) === null,
  );
  return firstOffered(everyday.slice(place + 1), usable, provider);
}

export function namedModel(
  provider: string,
  models: readonly CapabilityOption[],
  id: string,
  label: string | null = null,
): ModelRef {
  const listed = models.find((model) => model.id === id);
  if (!listed || id !== AGENT_DEFAULT_MODEL) {
    return { id, label: listed?.label ?? label ?? cardFor({ id }, provider)?.label ?? id };
  }
  const name = shownModelName(listed);
  const target = models.find(
    (model) => model.id !== AGENT_DEFAULT_MODEL && bareId(model.id) === name.toLowerCase(),
  );
  return { id, label: target?.label ?? cardFor({ id: name }, provider)?.label ?? name };
}
