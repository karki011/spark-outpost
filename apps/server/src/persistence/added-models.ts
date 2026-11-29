import { modelTierSchema, type ModelTier } from '@spark-outpost/contracts';
import type { Queryable } from './db.ts';

export interface AddedModel {
  tier: ModelTier;
  note: string;
}

export type AddedModels = Map<string, AddedModel>;

export async function addedModels(
  db: Queryable,
  workspaceId: string,
): Promise<Map<string, AddedModels>> {
  const { rows } = await db.query<{ provider: string; model: string; tier: string; note: string }>(
    `SELECT provider, model, tier, note FROM added_models WHERE workspace_id = $1`,
    [workspaceId],
  );
  const byProvider = new Map<string, AddedModels>();
  for (const row of rows) {
    const tier = modelTierSchema.safeParse(row.tier);
    if (!tier.success) continue;
    const added = byProvider.get(row.provider) ?? new Map<string, AddedModel>();
    added.set(row.model, { tier: tier.data, note: row.note });
    byProvider.set(row.provider, added);
  }
  return byProvider;
}

export async function saveAddedModel(
  db: Queryable,
  workspaceId: string,
  provider: string,
  model: string,
  added: AddedModel | null,
): Promise<void> {
  if (added === null) {
    await db.query(
      `DELETE FROM added_models WHERE workspace_id = $1 AND provider = $2 AND model = $3`,
      [workspaceId, provider, model],
    );
    return;
  }
  await db.query(
    `INSERT INTO added_models (workspace_id, provider, model, tier, note)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (workspace_id, provider, model)
     DO UPDATE SET tier = EXCLUDED.tier, note = EXCLUDED.note, updated_at = now()`,
    [workspaceId, provider, model, added.tier, added.note],
  );
}
