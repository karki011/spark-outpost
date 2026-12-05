import type { AssistantSettings, ProviderId } from '@spark-outpost/contracts';
import { fastEffortFor, fastModelFor, type OfferedModel } from '../providers/fast-tier.ts';

export interface AssistantPick {
  model: string | null;
  effort: string | null;
  fastEffort: string | null;
  noFastModel: boolean;
}

function offeredEffort(effort: string | null, efforts: readonly string[]): string | null {
  if (effort === null) return null;
  return efforts.length === 0 || efforts.includes(effort) ? effort : null;
}

export function assistantPick(
  settings: Pick<AssistantSettings, 'modelChoice' | 'model' | 'effort'>,
  provider: ProviderId,
  offered: readonly OfferedModel[],
  efforts: readonly string[],
): AssistantPick {
  const fastEffort = fastEffortFor(provider, efforts);
  const chosenEffort = offeredEffort(settings.effort, efforts);
  if (settings.modelChoice === 'fast') {
    const fast = fastModelFor(provider, offered);
    return {
      model: fast?.id ?? null,
      effort: chosenEffort ?? fastEffort,
      fastEffort,
      noFastModel: fast === null,
    };
  }
  const picked =
    settings.modelChoice === 'pick' && offered.some((model) => model.id === settings.model)
      ? settings.model
      : null;
  return { model: picked, effort: chosenEffort, fastEffort, noFastModel: false };
}
