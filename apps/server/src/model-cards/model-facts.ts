import {
  modelFactsMapSchema,
  retirementState,
  type ModelFacts,
  type ModelFactsMap,
  type ModelOption,
  type ModelRef,
} from '@spark-outpost/contracts';
import { nearestUsable } from '../model-access/nearest.ts';
import { cardFor, type CardModel } from './cards.ts';

export function storedModelFacts(value: unknown): ModelFactsMap {
  const parsed = modelFactsMapSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
}

function earlierDay(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  return a < b ? a : b;
}

export interface ModelLifecycle {
  retiresNotBefore: string | null;
  retired?: true;
  efforts?: string[];
  defaultEffort?: string;
  fast?: boolean;
}

export function modelLifecycle(
  model: CardModel,
  provider: string,
  facts: ModelFacts | undefined,
): ModelLifecycle {
  const card = cardFor(model, provider);
  const efforts = facts?.efforts ?? card?.reasoning.efforts;
  const defaultEffort = facts?.defaultEffort ?? card?.reasoning.defaultEffort ?? null;
  const offersDefault = defaultEffort !== null && (!efforts || efforts.includes(defaultEffort));
  return {
    retiresNotBefore: earlierDay(facts?.retiresOn ?? null, card?.retiresNotBefore ?? null),
    ...(card?.retired ? { retired: true } : {}),
    ...(efforts ? { efforts } : {}),
    ...(offersDefault ? { defaultEffort } : {}),
    ...(facts?.fast === undefined ? {} : { fast: facts.fast }),
  };
}

export function successorFor(
  provider: string,
  target: ModelRef,
  facts: ModelFactsMap,
  models: readonly ModelOption[],
  now: Date,
): ModelRef | null {
  const usable = (model: ModelOption) =>
    model.id !== target.id &&
    model.availability !== 'unusable' &&
    retirementState(model, now) === null;
  const reported = facts[target.id]?.successor;
  const upgrade = models.find((model) => model.id === reported && usable(model));
  const found = upgrade ?? nearestUsable(target, models, provider, now);
  return found ? { id: found.id, label: found.label } : null;
}
