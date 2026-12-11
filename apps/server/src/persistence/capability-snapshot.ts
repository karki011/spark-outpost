import type {
  AgentModeOption,
  CapabilityOption,
  ConfigOptionInfo,
  ModelFactsMap,
  ProviderId,
} from '@spark-outpost/contracts';
import { recordSnapshotAccess } from '../model-access/store.ts';
import type { FastOffer, ReportedModelAccess } from '../providers/provider.ts';
import type { Queryable } from './db.ts';

export interface CapabilitySnapshot {
  provider: ProviderId;
  access?: ReportedModelAccess | undefined;
  models: CapabilityOption[];
  efforts: CapabilityOption[];
  defaultModel: string | null;
  modes?: AgentModeOption[];
  defaultMode?: string | null;
  options?: ConfigOptionInfo[];
  facts?: ModelFactsMap | undefined;
  fast?: readonly FastOffer[] | undefined;
}

export async function saveCapabilities(
  db: Queryable,
  workspaceId: string,
  snapshot: CapabilitySnapshot,
): Promise<void> {
  await db.query(
    `INSERT INTO provider_capabilities
       (workspace_id, provider, models, efforts, default_model, modes, default_mode, config_options,
        model_facts)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::jsonb, '{}'::jsonb))
     ON CONFLICT (workspace_id, provider) DO UPDATE SET
       models = EXCLUDED.models, efforts = EXCLUDED.efforts,
       default_model = EXCLUDED.default_model, modes = EXCLUDED.modes,
       default_mode = EXCLUDED.default_mode, config_options = EXCLUDED.config_options,
       model_facts = COALESCE($9::jsonb, provider_capabilities.model_facts),
       captured_at = now()`,
    [
      workspaceId,
      snapshot.provider,
      JSON.stringify(snapshot.models),
      JSON.stringify(snapshot.efforts),
      snapshot.defaultModel,
      JSON.stringify(snapshot.modes ?? []),
      snapshot.defaultMode ?? null,
      JSON.stringify(snapshot.options ?? []),
      snapshot.facts ? JSON.stringify(snapshot.facts) : null,
    ],
  );
  for (const seen of snapshot.fast ?? []) {
    await db.query(
      `UPDATE provider_capabilities
       SET model_facts = jsonb_set(model_facts, ARRAY[$3::text],
         COALESCE(model_facts->$3, '{}'::jsonb) || jsonb_build_object('fast', $4::boolean))
       WHERE workspace_id = $1 AND provider = $2`,
      [workspaceId, snapshot.provider, seen.model, seen.offered],
    );
  }
  if (snapshot.access) {
    await recordSnapshotAccess(
      db,
      workspaceId,
      snapshot.provider,
      snapshot.models,
      snapshot.access,
    );
  }
}
