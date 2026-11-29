import type { ProviderId } from '@spark-outpost/contracts';
import {
  getCapabilities,
  saveCapabilities,
  type CapabilitySnapshot,
} from '../persistence/chat-settings.ts';
import type { Db } from '../persistence/db.ts';

const CHECK_EVERY_MS = 60 * 60 * 1000;
const FIRST_CHECK_MS = 60_000;
export const MODEL_LIST_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type ProbeCapabilities = (provider: ProviderId) => Promise<CapabilitySnapshot>;

async function connectedProviders(db: Db, workspaceId: string): Promise<ProviderId[]> {
  const { rows } = await db.query<{ provider: ProviderId }>(
    `SELECT provider FROM provider_connections
     WHERE workspace_id = $1 AND disconnected_at IS NULL`,
    [workspaceId],
  );
  return rows.map((row) => row.provider);
}

export async function refreshStaleModelLists(
  db: Db,
  workspaceId: string,
  probe: ProbeCapabilities,
  now: Date,
): Promise<ProviderId[]> {
  const refreshed: ProviderId[] = [];
  for (const provider of await connectedProviders(db, workspaceId)) {
    const known = await getCapabilities(db, workspaceId, provider);
    const age = known ? now.getTime() - Date.parse(known.capturedAt) : Infinity;
    if (age < MODEL_LIST_MAX_AGE_MS) continue;
    try {
      await saveCapabilities(db, workspaceId, await probe(provider));
      refreshed.push(provider);
    } catch (error) {
      console.error(`Could not refresh the ${provider} model list`, error);
    }
  }
  return refreshed;
}

export interface ModelListSweep {
  stop(): void;
}

export function startModelListSweep(
  db: Db,
  workspaceId: string,
  probe: ProbeCapabilities,
): ModelListSweep {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await refreshStaleModelLists(db, workspaceId, probe, new Date());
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
