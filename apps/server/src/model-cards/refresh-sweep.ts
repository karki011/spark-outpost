import type { ModelFactsMap, ProviderId } from '@spark-outpost/contracts';
import { dropCardedAddedModels } from '../persistence/added-models.ts';
import {
  getCapabilities,
  saveCapabilities,
  type CapabilitySnapshot,
} from '../persistence/chat-settings.ts';
import type { Db } from '../persistence/db.ts';
import { saveModelFacts } from '../persistence/model-facts.ts';

const CHECK_EVERY_MS = 60 * 60 * 1000;
const FIRST_CHECK_MS = 60_000;
export const MODEL_LIST_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type ProbeCapabilities = (provider: ProviderId) => Promise<CapabilitySnapshot>;
export type ReadModelFacts = (provider: ProviderId) => Promise<ModelFactsMap | null>;

export interface FactsReader {
  read: ReadModelFacts;
  readAt: Map<ProviderId, number>;
}

async function connectedProviders(db: Db, workspaceId: string): Promise<ProviderId[]> {
  const { rows } = await db.query<{ provider: ProviderId }>(
    `SELECT provider FROM provider_connections
     WHERE workspace_id = $1 AND disconnected_at IS NULL`,
    [workspaceId],
  );
  return rows.map((row) => row.provider);
}

async function refreshFacts(
  db: Db,
  workspaceId: string,
  provider: ProviderId,
  facts: FactsReader,
  now: Date,
): Promise<void> {
  const age = now.getTime() - (facts.readAt.get(provider) ?? -Infinity);
  if (age < MODEL_LIST_MAX_AGE_MS) return;
  facts.readAt.set(provider, now.getTime());
  try {
    const read = await facts.read(provider);
    if (read) await saveModelFacts(db, workspaceId, provider, read);
  } catch (error) {
    console.error(`Could not read the ${provider} model facts`, error);
  }
}

export async function refreshStaleModelLists(
  db: Db,
  workspaceId: string,
  probe: ProbeCapabilities,
  now: Date,
  facts: FactsReader | null = null,
): Promise<ProviderId[]> {
  const refreshed: ProviderId[] = [];
  for (const provider of await connectedProviders(db, workspaceId)) {
    const known = await getCapabilities(db, workspaceId, provider);
    const age = known ? now.getTime() - Date.parse(known.capturedAt) : Infinity;
    if (age < MODEL_LIST_MAX_AGE_MS) {
      if (facts && known) await refreshFacts(db, workspaceId, provider, facts, now);
      continue;
    }
    try {
      await saveCapabilities(db, workspaceId, await probe(provider));
      facts?.readAt.set(provider, now.getTime());
      refreshed.push(provider);
    } catch (error) {
      console.error(`Could not refresh the ${provider} model list`, error);
    }
  }
  await dropCardedAddedModels(db, workspaceId);
  return refreshed;
}

export interface ModelListSweep {
  stop(): void;
}

export function startModelListSweep(
  db: Db,
  workspaceId: string,
  probe: ProbeCapabilities,
  readFacts: ReadModelFacts,
): ModelListSweep {
  const facts: FactsReader = { read: readFacts, readAt: new Map() };
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await refreshStaleModelLists(db, workspaceId, probe, new Date(), facts);
    } catch (error) {
      console.error('Could not check for new models', error);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), CHECK_EVERY_MS);
  timer.unref();
  const first = setTimeout(() => void tick(), FIRST_CHECK_MS);
  first.unref();
  return {
    stop() {
      clearInterval(timer);
      clearTimeout(first);
    },
  };
}
