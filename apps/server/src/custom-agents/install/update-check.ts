import type { AcpRegistryEntry } from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';
import { listRegistryAgents, saveUpdateCheck } from '../../persistence/registry-agents.ts';
import type { AcpRegistry, RegistrySnapshot } from '../registry.ts';
import type { DecideInstall, PlanContext } from './engine-types.ts';

const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
const UPKEEP_EVERY_MS = 60 * 60 * 1000;
const FIRST_CHECK_MS = 60_000;

export interface UpdateCheckDeps {
  db: Queryable;
  workspaceId: string;
  registry: Pick<AcpRegistry, 'snapshot'>;
  decide: DecideInstall;
  context: () => Promise<PlanContext>;
  now: () => Date;
}

function newVersion(
  entry: AcpRegistryEntry | undefined,
  installed: string,
  context: PlanContext,
  decide: DecideInstall,
): string | null {
  if (!entry || entry.version === installed) return null;
  const decision = decide(entry, context);
  return decision.ok && decision.plan.version !== installed ? decision.plan.version : null;
}

export async function saveUpdates(
  deps: Omit<UpdateCheckDeps, 'registry' | 'now'>,
  snapshot: RegistrySnapshot,
): Promise<void> {
  const { db, workspaceId, decide } = deps;
  const checkedAt = snapshot.fetchedAt;
  const older = (await listRegistryAgents(db, workspaceId)).filter(
    (saved) => !saved.checkedAt || new Date(saved.checkedAt) < checkedAt,
  );
  if (older.length === 0) return;
  const context = await deps.context();
  for (const { agent, plan } of older) {
    const entry = snapshot.entries.find(({ id }) => id === plan.registryId);
    const update = newVersion(entry, plan.version, context, decide);
    await saveUpdateCheck(db, workspaceId, agent.id, plan.version, update, checkedAt);
  }
}

export async function checkAgentUpdates(deps: UpdateCheckDeps): Promise<void> {
  const agents = await listRegistryAgents(deps.db, deps.workspaceId);
  const due = deps.now().getTime() - CHECK_EVERY_MS;
  if (!agents.some(({ checkedAt }) => !checkedAt || Date.parse(checkedAt) <= due)) return;
  const snapshot = await deps.registry.snapshot();
  if (snapshot && !snapshot.stale) await saveUpdates(deps, snapshot);
}

export interface AgentUpkeep {
  stop(): void;
}

export function startAgentUpkeep(
  installs: { sweep(): Promise<void>; checkUpdates(): Promise<void> },
  everyMs = UPKEEP_EVERY_MS,
  firstMs = FIRST_CHECK_MS,
): AgentUpkeep {
  let running = false;
  const once = async (work: () => Promise<void>) => {
    if (running) return;
    running = true;
    await work().catch((error: unknown) => console.error('Could not look after agents', error));
    running = false;
  };
  const first = setTimeout(() => void once(() => installs.checkUpdates()), firstMs);
  const timer = setInterval(
    () =>
      void once(async () => {
        await installs.sweep();
        await installs.checkUpdates();
      }),
    everyMs,
  );
  first.unref();
  timer.unref();
  return {
    stop() {
      clearTimeout(first);
      clearInterval(timer);
    },
  };
}
