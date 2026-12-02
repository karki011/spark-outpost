import type { Db } from '../persistence/db.ts';
import { isCancelRequested } from '../persistence/run-events.ts';
import { sessionCommands } from '../persistence/session-commands.ts';
import { runChanges } from '../projects/run-changes.ts';
import type { SessionPlan } from '../run-store/run-sessions.ts';
import { usesConversationSession } from './conversation-session.ts';
import type { RunInput } from './run-input.ts';
import { CREW_STOPPED_NOTE, STOPPED_NOTE, stoppedFollowUp } from './session-decision.ts';
import { loadSessionHandoff, missedMessages } from './session-handoff.ts';
import { turnResume } from './turn-resume.ts';

const COULD_NOT_REOPEN = "the agent couldn't reopen it";
const PROVIDER_CHANGED = 'the agent changed';

async function usedAnotherProvider(db: Db, conversationId: string, provider: string) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM provider_sessions
     WHERE conversation_id = $1 AND provider <> $2 AND starts_with(agent_key, 'chat:') LIMIT 1`,
    [conversationId, provider],
  );
  return rowCount === 1;
}

async function userStopped(db: Db, input: RunInput, resumeKey: string | null): Promise<boolean> {
  if (!resumeKey) return true;
  const { rows } = await db.query<{ parent: string | null }>(
    `SELECT parent_run_id AS parent FROM runs
     WHERE conversation_id = $1 AND id <> $2 AND route->>'resumeKey' = $3
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    [input.identity.threadId, input.identity.runId, resumeKey],
  );
  const parent = rows[0]?.parent ?? null;
  return parent !== null && isCancelRequested(db, parent);
}

async function stoppedChanges(
  db: Db,
  input: RunInput,
  resumeKey: string | null,
): Promise<string[]> {
  const scope = resumeKey ? "route->>'resumeKey' = $3" : 'parent_run_id IS NULL';
  const { rows } = await db.query<{ owner: string; status: string }>(
    `SELECT COALESCE(parent_run_id, id) AS owner, status FROM runs
     WHERE conversation_id = $1 AND id <> $2 AND ${scope}
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    [input.identity.threadId, input.identity.runId, ...(resumeKey ? [resumeKey] : [])],
  );
  const stopped = rows[0];
  if (stopped?.status !== 'cancelled') return [];
  const changes = await runChanges(db, input.workspaceId, stopped.owner, true).catch(() => null);
  return changes?.files.map((file) => file.path) ?? [];
}

export async function planTurnSession(
  db: Db,
  input: RunInput,
  idleMs: number,
  now: Date,
): Promise<SessionPlan | null> {
  const chatTurn = usesConversationSession(input);
  const resumeKey = input.resumeKey ?? null;
  if (!chatTurn && !resumeKey) return null;
  const conversationId = input.identity.threadId;
  const resumed = await turnResume(db, input, idleMs, now);
  const { conversation, key, stored, decision } = resumed;
  const handoffReason = !(conversation && chatTurn)
    ? null
    : decision.resume
      ? COULD_NOT_REOPEN
      : !stored && (await usedAnotherProvider(db, conversationId, input.provider))
        ? PROVIDER_CHANGED
        : null;
  const handoff = handoffReason
    ? await loadSessionHandoff(db, input, handoffReason).catch((error: unknown) => {
        console.error('Could not build the session handoff', error);
        return null;
      })
    : null;
  const missed =
    conversation && stored && decision.resume
      ? await missedMessages(db, input, stored.lastUsedAt, stored.lastReplyHash, key).catch(
          () => [],
        )
      : [];
  const commands = decision.resume && stored ? await sessionCommands(db, stored.id) : [];
  const followUp =
    decision.resume && decision.stopped
      ? stoppedFollowUp(
          input.followUp ?? input.prompt,
          await stoppedChanges(db, input, chatTurn ? null : resumeKey),
          chatTurn || (await userStopped(db, input, resumeKey)) ? STOPPED_NOTE : CREW_STOPPED_NOTE,
        )
      : input.followUp;
  return { ...resumed, chatTurn, handoffReason, handoff, missed, commands, followUp };
}
