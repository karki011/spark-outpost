import type { RunChanges } from '@spark-outpost/contracts';
import { BadRequestError } from '../api/validation.ts';
import { handoff } from '../usage/handoff.ts';
import { prepareTurn } from '../compaction/prepare-turn.ts';
import { placeChatOrStop } from '../orchestration/chat-place.ts';
import { handToSparks } from '../orchestration/spark-handoff.ts';
import type { Handoff } from '../orchestration/spark-child.ts';
import type { UsageWait } from '../persistence/usage-waits.ts';
import { withWorkflowReport, workflowTurn } from '../crew-flows/workflow-turn.ts';
import { isWrapUp } from '../threads/user-asked.ts';
import { replyToWrapUp } from '../threads/wrap-up-turn.ts';
import type { Lease } from '../persistence/jobs.ts';
import { LeaseLostError } from '../run-store/run-store.ts';
import type { SparkPreferences } from '../persistence/setup.ts';
import { plansThisTurn } from '../plans/plan-mode.ts';
import { runAgentTurn, startControl, type TurnResult } from './agent-turn.ts';
import type { ChatTurnContext, ChatTurnDeps, ChatTurnHooks } from './chat-turn-hooks.ts';
import { withChatPrompt } from './chat-turn-prompt.ts';
import { chatTurnSteps } from './chat-turn-steps.ts';
import { failSafely, finishRun } from './execute-run.ts';
import { withLateInbox } from './late-inbox.ts';
import { planNote } from './plan-recorder.ts';
import { noteProjectMove } from './project-move.ts';
import { withChatFolder } from './chat-folder.ts';
import { storeAppender } from './run-appender.ts';
import { runEvents } from './run-events.ts';
import { createStartClock, startsReply } from './start-clock.ts';
import { noteRevertedFiles } from './revert-note.ts';
import type { RunInput } from './run-input.ts';
import { holdTurnOnUsageLimit } from './usage-hold.ts';
import { withUsageResumeNote } from './usage-wait.ts';

type Start = Omit<ChatTurnContext, 'input'> & { hooks: ChatTurnHooks };

interface Ready {
  input: RunInput;
  prefs: SparkPreferences;
}

async function readyToWork(start: Start, asked: RunInput): Promise<Ready | null> {
  const { deps, append, hooks } = start;
  const prefs = await deps.runStore.preferences(asked.workspaceId);
  if (prefs.instructionsNote) await planNote(append, prefs.instructionsNote);
  const input = hooks.planTurn
    ? await hooks.planTurn(deps.db, asked)
    : { ...asked, planning: plansThisTurn(asked) };
  if (input.mode !== 'do') return { input, prefs };
  const placed = await placeChatOrStop(deps, input, start, { create: true });
  return placed ? { input: placed.input, prefs } : null;
}

async function afterReply(
  turn: ChatTurnContext,
  hooks: ChatTurnHooks,
  reply: TurnResult,
  seen: { changes?: RunChanges },
): Promise<TurnResult> {
  const { deps, lease, input } = turn;
  if (input.mode === 'do' && reply.outcome !== 'lease_lost') {
    await deps.runStore
      .recordRunEnds(input.workspaceId, lease.runId)
      .catch((error: unknown) => console.error('Could not record where the run ended', error));
  }
  if (reply.outcome !== 'succeeded') return reply;
  await hooks.replied?.(turn);
  const result = hooks.publish ? await hooks.publish(turn, reply) : reply;
  if (!hooks.changesKept || input.mode !== 'do' || result.outcome === 'lease_lost') return result;
  const changes = await deps.runStore.runChanges(input.workspaceId, lease.runId);
  seen.changes = changes;
  if (changes.files.length > 0) await hooks.changesKept(turn, changes.files);
  await hooks.turnEnded?.(turn, changes.files.length > 0);
  return result;
}

function untilNextTurn<T>(start: Start, work: () => Promise<T>): Promise<T> {
  const { deps, lease, append } = start;
  const options = {
    topRunId: lease.runId,
    append,
    ...(deps.inboxPollMs === undefined ? {} : { pollMs: deps.inboxPollMs }),
  };
  return withLateInbox(deps.runStore, options, work);
}

async function runAgentCycle(
  start: Start,
  input: RunInput,
  seen: { changes?: RunChanges },
): Promise<void> {
  const { deps, lease, append, control, hooks } = start;
  const reply = await runAgentTurn(deps, lease, input, append, control);
  await deps.runStore.keepChatFiles(deps.chatFolders, input, lease);
  const turn = { deps, lease, input, append, control };
  const result = await untilNextTurn(start, () => afterReply(turn, hooks, reply, seen));
  await finishRun(append, input.identity, result, true);
}

async function handOff(h: Handoff, wait: UsageWait): Promise<RunInput | 'finished'> {
  if (wait.prompt !== null) return { ...h.input, prompt: wait.prompt };
  const input = await withWorkflowReport(h);
  return handToSparks({ ...h, input });
}

const NO_LANE_RUN = 'This workflow run could not be found, so it did not start.';

async function runWorkflowLane(start: Start, input: RunInput): Promise<boolean> {
  const { deps, lease, append, control } = start;
  const placed = await placeChatOrStop(deps, input, start, {
    create: false,
    waitForDependencies: true,
  });
  if (!placed) return false;
  const ended = await workflowTurn({ deps, lease, input: placed.input, append, control }, false);
  if (ended === 'held') return true;
  if (ended !== 'finished') await failSafely(append, new Error(NO_LANE_RUN));
  return false;
}

async function runTurn(deps: ChatTurnDeps, lease: Lease, hooks: ChatTurnHooks): Promise<void> {
  const append = storeAppender(deps.runStore, lease);
  const control = startControl(deps, lease);
  const start = { deps, lease, append, control, hooks };
  const seen: { changes?: RunChanges } = {};
  let quota = false;
  const clock = createStartClock();
  let input = await deps.runStore.runInput(lease.runId);
  let held = false;
  try {
    await append(runEvents.started(input.identity), { transition: { status: 'running' } });
    input = await withChatFolder(deps.chatFolders, input);
    await deps.beforeExpiry?.interrupt(input.identity.threadId);
    if (input.agentCycle) return await runAgentCycle(start, input, seen);
    if (input.workflowLane) {
      held = await runWorkflowLane(start, input);
      return;
    }
    input = await noteProjectMove(deps.db, input, append, deps.chatFolders);
    const placed = await placeChatOrStop(deps, input, start, { create: false });
    if (!placed) return;
    const prepared = await prepareTurn(deps, lease, placed.input, append, control);
    if (!prepared) return;
    clock.mark('place and prepare');
    const reverted = await noteRevertedFiles(deps.db, prepared);
    input = reverted.input;
    if (isWrapUp(input)) {
      const prompted = await withChatPrompt(deps, input);
      return await replyToWrapUp(prompted, lease, input, append, control);
    }
    const wait = await deps.runStore.usageWait(lease.runId);
    const handed = await handOff({ deps, lease, input, append, control }, wait);
    if (handed === 'finished') return;
    const ready = await readyToWork(start, handed);
    if (!ready) return;
    input = withUsageResumeNote(ready.input, wait);
    clock.mark('work place');
    const prompted = await withChatPrompt(deps, input, ready.prefs);
    const started = { chat: input.identity.threadId, provider: input.provider };
    const answer = () =>
      runAgentTurn(prompted, lease, input, append, control, {
        prefs: ready.prefs,
        clock,
        onOutput: (output) => {
          const line = startsReply(output) ? clock.firstOutput() : null;
          if (line) {
            console.log(`Turn start of chat ${started.chat} (${started.provider}): ${line}`);
          }
        },
      });
    const reply = await (input.assistant ? untilNextTurn(start, answer) : answer());
    await deps.runStore.keepChatFiles(deps.chatFolders, input, lease);
    held = await holdTurnOnUsageLimit(deps.runStore, lease, {
      input,
      prompt: handed.prompt,
      reply,
      append,
    });
    if (held) return;
    if (reply.outcome === 'succeeded') await reverted.delivered();
    const turn = { deps: prompted, lease, input, append, control };
    const result = await untilNextTurn(start, () => afterReply(turn, hooks, reply, seen));
    await finishRun(append, input.identity, result, true);
    quota = result.quota === true;
  } catch (error) {
    if (error instanceof LeaseLostError || control.reason() === 'lease_lost') return;
    await deps.runStore.keepChatFiles(deps.chatFolders, input, lease);
    await failSafely(append, error);
  } finally {
    control.dispose();
    if (input.mode === 'do' && !input.chatFolder && !held) {
      await deps.runStore.recordKeptChanges(input.workspaceId, lease.runId, seen.changes);
    }
  }
  if (quota)
    await handoff(deps.db, input.workspaceId, lease.runId, 'auto').catch((e: unknown) => {
      if (!(e instanceof BadRequestError)) console.error('Automatic handoff failed', e);
    });
}

function chatTurnWith(hooks: ChatTurnHooks): (deps: ChatTurnDeps, lease: Lease) => Promise<void> {
  return (deps, lease) => runTurn(deps, lease, hooks);
}

export const runChatTurn = chatTurnWith(chatTurnSteps);
