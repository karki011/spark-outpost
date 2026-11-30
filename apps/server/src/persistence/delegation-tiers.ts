import { delegationTierSchema, type DelegationTier } from '@spark-outpost/contracts';
import type { TierChoices } from '../delegation-tiers/slots.ts';
import type { Queryable } from './db.ts';

export async function tierChoices(
  db: Queryable,
  workspaceId: string,
): Promise<Map<string, TierChoices>> {
  const { rows } = await db.query<{ provider: string; tier: string; model: string }>(
    `SELECT provider, tier, model FROM delegation_tiers WHERE workspace_id = $1`,
    [workspaceId],
  );
  const byProvider = new Map<string, TierChoices>();
  for (const row of rows) {
    const tier = delegationTierSchema.safeParse(row.tier);
    if (!tier.success) continue;
    const choices = byProvider.get(row.provider) ?? {};
    choices[tier.data] = row.model;
    byProvider.set(row.provider, choices);
  }
  return byProvider;
}

export async function setTierChoice(
  db: Queryable,
  workspaceId: string,
  provider: string,
  tier: DelegationTier,
  model: string | null,
): Promise<void> {
  if (model === null) {
    await db.query(
      `DELETE FROM delegation_tiers WHERE workspace_id = $1 AND provider = $2 AND tier = $3`,
      [workspaceId, provider, tier],
    );
    return;
  }
  await db.query(
    `INSERT INTO delegation_tiers (workspace_id, provider, tier, model)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (workspace_id, provider, tier)
     DO UPDATE SET model = EXCLUDED.model, updated_at = now()`,
    [workspaceId, provider, tier, model],
  );
}
