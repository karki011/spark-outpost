import type { AgentCliView, ModelCardsResponse, ProviderId } from '@spark-outpost/contracts';
import { getCapabilities } from '../persistence/chat-settings.ts';
import type { Queryable } from '../persistence/db.ts';
import { addedModels } from '../persistence/added-models.ts';
import { tierChoices } from '../persistence/delegation-tiers.ts';
import { listModelStats } from '../persistence/model-stats.ts';
import { catalog } from '../providers/catalog.ts';
import { retiringPicks } from './retiring-picks.ts';
import { modelCardsView, type ProviderSnapshot } from './view.ts';

async function connectedProviders(db: Queryable, workspaceId: string): Promise<Set<string>> {
  const { rows } = await db.query<{ provider: string }>(
    `SELECT provider FROM provider_connections
     WHERE workspace_id = $1 AND disconnected_at IS NULL`,
    [workspaceId],
  );
  return new Set(rows.map((row) => row.provider));
}

export type CliReader = (provider: ProviderId) => Promise<AgentCliView | null>;

const noCli: CliReader = () => Promise.resolve(null);

async function snapshots(
  db: Queryable,
  workspaceId: string,
  readCli: CliReader,
): Promise<ProviderSnapshot[]> {
  const [connected, choices, added] = await Promise.all([
    connectedProviders(db, workspaceId),
    tierChoices(db, workspaceId),
    addedModels(db, workspaceId),
  ]);
  return Promise.all(
    catalog.map(async (entry) => {
      const capabilities = await getCapabilities(db, workspaceId, entry.id);
      return {
        provider: entry.id,
        connected: connected.has(entry.id),
        doAvailable: entry.doAvailable,
        models: capabilities?.models ?? [],
        defaultModel: capabilities?.defaultModel ?? null,
        tierChoices: choices.get(entry.id) ?? {},
        modelsCheckedAt: capabilities?.capturedAt ?? null,
        addedModels: added.get(entry.id) ?? new Map(),
        cli: connected.has(entry.id) ? await readCli(entry.id) : null,
      };
    }),
  );
}

export async function loadModelCards(
  db: Queryable,
  workspaceId: string,
  now: Date,
  readCli: CliReader = noCli,
): Promise<ModelCardsResponse> {
  const [providers, stats, picks] = await Promise.all([
    snapshots(db, workspaceId, readCli),
    listModelStats(db),
    retiringPicks(db, workspaceId, now),
  ]);
  return { ...modelCardsView(providers, stats, now), retiringPicks: picks };
}
