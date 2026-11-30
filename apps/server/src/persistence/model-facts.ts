import type { ModelFactsMap, ProviderId } from '@spark-outpost/contracts';
import { storedModelFacts } from '../model-cards/model-facts.ts';
import type { Queryable } from './db.ts';

export async function saveModelFacts(
  db: Queryable,
  workspaceId: string,
  provider: ProviderId,
  facts: ModelFactsMap,
): Promise<void> {
  await db.query(
    `UPDATE provider_capabilities SET model_facts = $3
     WHERE workspace_id = $1 AND provider = $2`,
    [workspaceId, provider, JSON.stringify(facts)],
  );
}

export async function loadModelFacts(
  db: Queryable,
  workspaceId: string,
  provider: ProviderId,
): Promise<ModelFactsMap> {
  const { rows } = await db.query<{ model_facts: unknown }>(
    `SELECT model_facts FROM provider_capabilities WHERE workspace_id = $1 AND provider = $2`,
    [workspaceId, provider],
  );
  return storedModelFacts(rows[0]?.model_facts);
}
