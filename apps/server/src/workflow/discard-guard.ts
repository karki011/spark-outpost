import type { ApprovalRequest } from '../approvals/decide.ts';
import type { GateAnswer } from '../providers/provider.ts';
import { saveBeforeDiscard } from '../projects/discard-recovery.ts';
import type { RunCards } from '../run-store/run-store.ts';
import type { Append } from './agent-turn.ts';
import { runEvents } from './run-events.ts';

export const UNSAVED =
  'Spark could not save this checkout before discarding work. The command was stopped.';

export async function protectDiscard(
  store: Pick<RunCards, 'insertCard'>,
  runId: string,
  append: Append,
  request: ApprovalRequest,
) {
  for (const recovery of await saveBeforeDiscard(request)) {
    const card = await store.insertCard(
      {
        runId,
        toolCallId: 'recovery-' + crypto.randomUUID(),
        rpcId: null,
        kind: 'execute',
        title: 'Saved before discard',
        payload: { recovery, paths: [], diffs: [], command: null, cwd: null, truncated: false },
        options: [],
        reason: null,
      },
      { status: 'allowed', decidedBy: 'level', optionId: null },
    );
    await append(runEvents.approvalRequested(card));
  }
}

export async function protectedAnswer(
  answer: GateAnswer,
  request: ApprovalRequest,
  deps: { runStore: RunCards; runId: string; append: Append },
  signal: AbortSignal,
): Promise<GateAnswer> {
  if (answer.outcome !== 'selected' || !answer.allowed || !request.command) return answer;
  try {
    await protectDiscard(deps.runStore, deps.runId, deps.append, request);
    return signal.aborted ? { outcome: 'cancelled', note: 'Stopped while saving work.' } : answer;
  } catch {
    return { outcome: 'cancelled', note: UNSAVED };
  }
}
