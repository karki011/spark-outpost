import { providerIdSchema } from '@spark-outpost/contracts';
import { getCapabilities } from '../persistence/chat-settings.ts';
import type { Queryable } from '../persistence/db.ts';
import { addedModels } from '../persistence/added-models.ts';
import { tierChoices } from '../persistence/delegation-tiers.ts';
import { providerDelegation, spawnModels, type SpawnModel } from './slots.ts';

export async function delegationModelsFor(
  db: Queryable,
  workspaceId: string,
  provider: string,
): Promise<SpawnModel[]> {
  const known = providerIdSchema.safeParse(provider);
  if (!known.success) return [];
  const [capabilities, choices, added] = await Promise.all([
    getCapabilities(db, workspaceId, known.data),
    tierChoices(db, workspaceId),
    addedModels(db, workspaceId),
  ]);
  const delegation = providerDelegation(
    known.data,
    capabilities?.models ?? [],
    choices.get(known.data) ?? {},
    new Date(),
    added.get(known.data),
  );
  return spawnModels(known.data, delegation);
}
