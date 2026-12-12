import {
  providerIdSchema,
  type ModelOption,
  type SparkAssigned,
  type SparkAssignment,
} from '@spark-outpost/contracts';
import { delegationModelsFor } from '../delegation-tiers/load.ts';
import type { SpawnModel } from '../delegation-tiers/slots.ts';
import type { Queryable } from '../persistence/db.ts';
import { getCapabilities } from '../persistence/chat-settings.ts';

export interface AssignFacts {
  tiers: readonly SpawnModel[];
  models: readonly ModelOption[];
  efforts: readonly string[];
}

function sameText(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function modelNamed(wanted: string, models: readonly ModelOption[]): string | null {
  if (models.length === 0) return wanted;
  const found = models.find((model) => model.id === wanted || sameText(model.label, wanted));
  return found?.id ?? null;
}

export function pickModel(
  assignment: Pick<SparkAssignment, 'tier' | 'model'>,
  facts: Pick<AssignFacts, 'tiers' | 'models'>,
): { model: string; assigned: SparkAssigned } | null {
  if (assignment.tier) {
    const line = facts.tiers.find((tier) => tier.tier === assignment.tier);
    if (line) return { model: line.id, assigned: assignment.tier };
  }
  if (!assignment.model) return null;
  const model = modelNamed(assignment.model, facts.models);
  return model ? { model, assigned: 'model' } : null;
}

export function assignmentFor(
  assignments: readonly SparkAssignment[],
  sparkId: string,
): SparkAssignment | null {
  return assignments.find((assignment) => assignment.sparkId === sparkId) ?? null;
}

export async function assignFacts(
  db: Queryable,
  workspaceId: string,
  provider: string,
): Promise<AssignFacts> {
  const known = providerIdSchema.safeParse(provider);
  const capabilities = known.success ? await getCapabilities(db, workspaceId, known.data) : null;
  return {
    tiers: await delegationModelsFor(db, workspaceId, provider),
    models: capabilities?.models ?? [],
    efforts: (capabilities?.efforts ?? []).map((effort) => effort.id),
  };
}
