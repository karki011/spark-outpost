import {
  providerIdSchema,
  retirementState,
  shortModelLabel,
  type ModelOption,
  type ProviderId,
  type RetiringPick,
} from '@spark-outpost/contracts';
import { providerDelegation } from '../delegation-tiers/slots.ts';
import { getCapabilities } from '../persistence/chat-settings.ts';
import type { Queryable } from '../persistence/db.ts';
import { loadModelFacts } from '../persistence/model-facts.ts';
import { cardFor } from './cards.ts';
import { modelLifecycle, successorFor } from './model-facts.ts';

const SAVED_PICKS = `
  SELECT provider, model, count(*)::int AS count FROM (
    SELECT provider, model FROM provider_connections
      WHERE workspace_id = $1 AND disconnected_at IS NULL AND model IS NOT NULL
    UNION ALL
    SELECT provider, model FROM delegation_tiers WHERE workspace_id = $1
    UNION ALL
    SELECT provider, model FROM teammates
      WHERE workspace_id = $1 AND provider IS NOT NULL AND model IS NOT NULL
    UNION ALL
    SELECT meeting_provider, meeting_model FROM profiles
      WHERE workspace_id = $1 AND meeting_provider IS NOT NULL AND meeting_model IS NOT NULL
    UNION ALL
    SELECT assistant_provider, assistant_model FROM profiles
      WHERE workspace_id = $1 AND assistant_model_choice = 'pick'
        AND assistant_provider IS NOT NULL AND assistant_model IS NOT NULL
  ) picks GROUP BY provider, model ORDER BY provider, model`;

interface ProviderModels {
  models: ModelOption[];
  facts: Awaited<ReturnType<typeof loadModelFacts>>;
}

async function providerModels(
  db: Queryable,
  workspaceId: string,
  provider: ProviderId,
): Promise<ProviderModels> {
  const [capabilities, facts] = await Promise.all([
    getCapabilities(db, workspaceId, provider),
    loadModelFacts(db, workspaceId, provider),
  ]);
  return { models: capabilities?.models ?? [], facts };
}

function pickedModel(provider: ProviderId, id: string, known: ProviderModels): ModelOption {
  const listed = known.models.find((model) => model.id === id);
  if (listed) return listed;
  const label = cardFor({ id }, provider)?.label ?? id;
  return { id, label, description: null, ...modelLifecycle({ id }, provider, known.facts[id]) };
}

export async function retiringPicks(
  db: Queryable,
  workspaceId: string,
  now: Date,
): Promise<RetiringPick[]> {
  const { rows } = await db.query<{ provider: string; model: string; count: number }>(SAVED_PICKS, [
    workspaceId,
  ]);
  const cache = new Map<ProviderId, ProviderModels>();
  const picks: RetiringPick[] = [];
  for (const row of rows) {
    const provider = providerIdSchema.safeParse(row.provider);
    if (!provider.success) continue;
    const known =
      cache.get(provider.data) ?? (await providerModels(db, workspaceId, provider.data));
    cache.set(provider.data, known);
    const model = pickedModel(provider.data, row.model, known);
    const state = retirementState(model, now);
    if (!state) continue;
    const label = cardFor(model, provider.data)?.label ?? shortModelLabel(model.label);
    picks.push({
      provider: provider.data,
      model: model.id,
      label,
      state,
      on: model.retiresNotBefore ?? null,
      count: row.count,
      successor: successorFor(provider.data, model, known.facts, known.models, now),
    });
  }
  return picks;
}

export class SwitchRefusedError extends Error {}

export interface SwitchedPicks {
  connections: number;
  tiers: number;
  sparks: string[];
  meetings: number;
  assistant: number;
}

export async function switchPicks(
  db: Queryable,
  workspaceId: string,
  provider: ProviderId,
  from: string,
  to: string,
  now: Date,
): Promise<SwitchedPicks> {
  const { models } = await providerModels(db, workspaceId, provider);
  const target = models.find((model) => model.id === to);
  if (!target || target.availability === 'unusable' || retirementState(target, now) !== null) {
    throw new SwitchRefusedError('That model can’t take over these settings.');
  }
  const spawnable = providerDelegation(provider, models, {}, now).options.some(
    (option) => option.id === to,
  );
  const update = async (sql: string) =>
    (await db.query(sql, [workspaceId, provider, from, to])).rowCount ?? 0;
  return {
    connections: await update(
      `UPDATE provider_connections SET model = $4
       WHERE workspace_id = $1 AND provider = $2 AND model = $3 AND disconnected_at IS NULL`,
    ),
    tiers: spawnable
      ? await update(
          `UPDATE delegation_tiers SET model = $4, updated_at = now()
           WHERE workspace_id = $1 AND provider = $2 AND model = $3`,
        )
      : 0,
    sparks: (
      await db.query<{ id: string }>(
        `UPDATE teammates SET model = $4, updated_at = now()
         WHERE workspace_id = $1 AND provider = $2 AND model = $3 RETURNING id`,
        [workspaceId, provider, from, to],
      )
    ).rows.map((row) => row.id),
    meetings: await update(
      `UPDATE profiles SET meeting_model = $4
       WHERE workspace_id = $1 AND meeting_provider = $2 AND meeting_model = $3`,
    ),
    assistant: await update(
      `UPDATE profiles SET assistant_model = $4
       WHERE workspace_id = $1 AND assistant_provider = $2 AND assistant_model = $3
         AND assistant_model_choice = 'pick'`,
    ),
  };
}
