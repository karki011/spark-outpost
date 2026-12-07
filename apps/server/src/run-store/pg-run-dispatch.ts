import { isPluginReviewRun } from '../agent-config/user-plugins/review-store.ts';
import { isMeetingNotesRun } from '../meetings/notes-model.ts';
import type { Db } from '../persistence/db.ts';
import { isSuggestionRun } from '../persistence/chat-suggestions.ts';
import { isDigestRun } from '../persistence/digests.ts';
import { insertChildRun, loadOrchestration } from '../persistence/orchestrations.ts';
import { recapRunKind } from '../persistence/week-recaps.ts';
import { drainQueue, type ResolveTarget } from '../workflow/queue-drain.ts';
import type { RunChildren } from './run-children.ts';
import type { RunDispatch, RunKind } from './run-dispatch.ts';

async function runKind(db: Db, runId: string): Promise<RunKind> {
  if (await isPluginReviewRun(db, runId)) return { kind: 'plugin_review' };
  const recap = await recapRunKind(db, runId);
  if (recap) return { kind: 'recap', recap };
  if (await isMeetingNotesRun(db, runId)) return { kind: 'meeting_notes' };
  if (await isSuggestionRun(db, runId)) return { kind: 'chat_suggestions' };
  if (await isDigestRun(db, runId)) return { kind: 'digest' };
  return { kind: 'chat' };
}

async function sendNextQueued(db: Db, runId: string, target: ResolveTarget): Promise<void> {
  const { rows } = await db.query<{ conversation_id: string }>(
    'SELECT conversation_id FROM runs WHERE id = $1 AND parent_run_id IS NULL',
    [runId],
  );
  const conversationId = rows[0]?.conversation_id;
  if (!conversationId) return;
  await drainQueue(db, conversationId, target).catch((error: unknown) =>
    console.error(`Could not send the queued message for chat ${conversationId}`, error),
  );
}

export function pgRunDispatch(db: Db, target: ResolveTarget): RunDispatch & RunChildren {
  return {
    runKind: (runId) => runKind(db, runId),
    sendNextQueued: (runId) => sendNextQueued(db, runId, target),
    startChildRun: (child, leaseSeconds) => insertChildRun(db, child, leaseSeconds),
    orchestration: (runId) => loadOrchestration(db, runId),
  };
}
