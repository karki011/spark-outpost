import type { Queryable } from '../persistence/db.ts';
import { getCustomAgent } from '../persistence/custom-agents.ts';
import { assignFacts, type AssignFacts } from './assigned-settings.ts';
import type { StepAgentDeps } from './step-agent.ts';

export async function connectedProviders(db: Queryable, workspaceId: string): Promise<Set<string>> {
  const { rows } = await db.query<{ provider: string }>(
    `SELECT provider FROM provider_connections
     WHERE workspace_id = $1 AND disconnected_at IS NULL`,
    [workspaceId],
  );
  return new Set(rows.map((row) => row.provider));
}

export async function stepAgentDeps(
  db: Queryable,
  workspaceId: string,
  available: (provider: string) => boolean,
): Promise<Omit<StepAgentDeps, 'appliesMode'>> {
  const connected = await connectedProviders(db, workspaceId);
  const facts = new Map<string, Promise<AssignFacts>>();
  const empty: AssignFacts = { tiers: [], models: [], efforts: [] };
  return {
    setUp: (provider) => connected.has(provider) && available(provider),
    facts: (provider) => {
      const known = facts.get(provider);
      if (known) return known;
      const loaded = assignFacts(db, workspaceId, provider).catch(() => empty);
      facts.set(provider, loaded);
      return loaded;
    },
    customAgentName: async (id) => (await getCustomAgent(db, workspaceId, id))?.name ?? null,
  };
}
