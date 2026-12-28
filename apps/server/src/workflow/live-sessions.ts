import { closedChats, startAgentCycleRun } from '../persistence/agent-cycle-runs.ts';
import type { Db } from '../persistence/db.ts';
import type { LiveSessions, Provider } from '../providers/provider.ts';
import type { ResolveTarget } from './queue-drain.ts';

export interface LiveSessionWatch {
  startWaitingCycles(): Promise<void>;
  sweep(): Promise<void>;
  workdirs(): string[];
  closeAll(): Promise<void>;
}

function withSessions(providers: ReadonlyMap<string, Provider>): [string, LiveSessions][] {
  return [...providers].flatMap(([name, provider]) =>
    provider.sessions ? [[name, provider.sessions] as [string, LiveSessions]] : [],
  );
}

export function watchLiveSessions(
  db: Db,
  providers: ReadonlyMap<string, Provider>,
  resolveTarget: ResolveTarget,
  wake: () => void,
): LiveSessionWatch {
  const watched = withSessions(providers);
  const startCycle = async (provider: string, conversationId: string) => {
    const target = await resolveTarget(conversationId);
    if (target.provider !== provider) return;
    if (await startAgentCycleRun(db, conversationId, target)) wake();
  };
  const tryCycle = (provider: string, conversationId: string) =>
    startCycle(provider, conversationId).catch((error: unknown) =>
      console.error(`Could not start the agent's own turn in chat ${conversationId}`, error),
    );
  for (const [provider, sessions] of watched) {
    sessions.onCycle((conversationId) => void tryCycle(provider, conversationId));
  }
  const startWaitingCycles = async () => {
    for (const [provider, sessions] of watched) {
      for (const conversationId of sessions.waiting()) await tryCycle(provider, conversationId);
    }
  };
  return {
    startWaitingCycles,
    async sweep() {
      for (const [, sessions] of watched) {
        const pilot = sessions.currentPilot?.();
        if (pilot) {
          const valid = await db.query(
            `SELECT 1 FROM runs r
           JOIN profiles p ON p.assistant_conversation_id=r.conversation_id
           JOIN provider_connections pc ON pc.workspace_id=p.workspace_id AND pc.provider=r.provider
           WHERE r.id=$1 AND r.voice_pilot AND p.mac_control AND pc.disconnected_at IS NULL
             AND r.cancel_requested_at IS NULL AND NOT (r.route ? 'pilotEnded')
             AND (p.assistant_history_from IS NULL OR r.created_at>=p.assistant_history_from)
             AND NOT EXISTS (SELECT 1 FROM runs newer WHERE newer.conversation_id=r.conversation_id
               AND newer.parent_run_id IS NULL AND newer.created_at >= r.created_at
               AND (NOT newer.voice_pilot OR newer.cancel_requested_at IS NOT NULL
                 OR newer.route ? 'pilotEnded' OR newer.status IN ('failed','cancelled','outcome_unknown')))`,
            [pilot],
          );
          if (!valid.rowCount) await sessions.discardPilot?.(pilot);
        }
        for (const conversationId of await closedChats(db, sessions.conversations())) {
          await sessions.close(conversationId);
        }
      }
      await startWaitingCycles();
    },
    workdirs: () => watched.flatMap(([, sessions]) => sessions.workdirs()),
    async closeAll() {
      await Promise.all(watched.map(([, sessions]) => sessions.closeAll()));
    },
  };
}
