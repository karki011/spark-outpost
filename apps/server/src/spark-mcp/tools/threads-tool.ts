import { providerConsent } from '../../persistence/provider-delegation.ts';
import { z } from 'zod';
import {
  THREAD_TASK_MAX,
  REMEMBER_PROVIDERS,
  SPARK_ACTION_OPTION,
  delegationPairs,
  threadPieceSchema,
  threadPlacement,
  type StartThreadsAction,
} from '@spark-outpost/contracts';
import { redactText, storableText } from '../../audit/redact.ts';
import { providerDelegation } from '../../delegation-tiers/slots.ts';
import { tierChoices } from '../../persistence/delegation-tiers.ts';
import { addedModels } from '../../persistence/added-models.ts';
import { THREAD_CANNOT_BE_PARENT } from '../../persistence/threads.ts';
import { coordinatesOwnThreads, turnStart } from '../../threads/asks.ts';
import { planFacts, PlanFactsError } from '../../threads/plan-facts.ts';
import { withSuggesterChoices } from '../../threads/suggester-choice.ts';
import { planThreads, type PlanFacts } from '../../threads/plan.ts';
import { AGENT_DEFAULT_EFFORT, modelNameIn } from '../../threads/thread-models.ts';
import { SuggestionError, suggestionThreadIds } from '../../threads/suggestions.ts';
import { deviceRefusal } from '../actions/ask-spark-limits.ts';
import { actionRun, auditAction, proposeAction } from '../actions/confirm.ts';
import { sparkTool, SparkToolError, type SparkToolContext } from '../tool.ts';

export const NOT_FROM_ANOTHER_CHAT =
  'This turn was started by a message from another chat, so it cannot start threads. Only a report or reply from one of this chat’s own threads can start a turn that does. Tell the user if the work needs splitting.';
export const ONLY_A_CHAT_IN_A_CAMP =
  'Only a chat in a camp starts threads, since each thread needs a worktree and a branch in the camp’s repository. Do the work here, with provider sub-agents for parts, or tell the user to link a folder to this chat.';
export const ONLY_A_CHAT_TURN = 'Only a chat’s own turn can start threads.';

const STARTED_NEXT =
  'The threads work under their own modes. Spark sends this chat a report when each one’s task ends, and one wrap-up when several have all ended. Do not poll or wait. Tell the user in a short phrase what started and why, then end your turn. You may start more, one at a time, in later turns.';

type Pieces = z.infer<typeof threadPieceSchema>[];

interface Checked {
  doneWhen: string;
  proof: string;
}

export function taskWithDoneCheck(task: string, { doneWhen, proof }: Checked): string {
  return `${task}\n\nDone when: ${doneWhen}\nProof: ${proof}`;
}

export function withDoneChecks(pieces: readonly (Pieces[number] & Checked)[]): Pieces {
  return pieces.map(({ doneWhen, proof, ...piece }) => {
    const task = taskWithDoneCheck(piece.task, { doneWhen, proof });
    if (task.length > THREAD_TASK_MAX) {
      const room = THREAD_TASK_MAX - (task.length - piece.task.length);
      throw new SparkToolError(
        `The task of “${piece.title}” leaves no room for its Done when and Proof lines. Shorten the task to ${room} characters or fewer and call again.`,
      );
    }
    return { ...piece, task };
  });
}

export async function parentOf(
  context: SparkToolContext,
  refusal?: string,
): Promise<{ id: string; title: string; runProvider: string | null }> {
  const { db } = context.deps;
  const { conversationId, runId } = context.scope;
  if (!conversationId || !runId) throw new SparkToolError(refusal ?? ONLY_A_CHAT_TURN);
  const { rows } = await db.query<{
    title: string;
    provider: string | null;
    thread: boolean;
    top: boolean;
    camp: boolean;
  }>(
    `SELECT c.title, r.provider, r.parent_run_id IS NULL AS top,
       EXISTS (SELECT 1 FROM threads s WHERE s.conversation_id = c.id) AS thread,
       EXISTS (SELECT 1 FROM conversation_projects cp WHERE cp.conversation_id = c.id) AS camp
     FROM conversations c JOIN runs r ON r.conversation_id = c.id
     WHERE c.id = $1 AND r.id = $2`,
    [conversationId, runId],
  );
  const row = rows[0];
  if (!row?.top) throw new SparkToolError(refusal ?? ONLY_A_CHAT_TURN);
  if (row.thread) throw new SparkToolError(refusal ?? THREAD_CANNOT_BE_PARENT);
  if (!row.camp) throw new SparkToolError(refusal ?? ONLY_A_CHAT_IN_A_CAMP);
  const startedBy = await turnStart(db, runId);
  if (startedBy && !coordinatesOwnThreads(startedBy)) {
    throw new SparkToolError(refusal ?? NOT_FROM_ANOTHER_CHAT);
  }
  return { id: conversationId, title: row.title, runProvider: row.provider };
}

interface Planned {
  action: StartThreadsAction;
  agents: PlanFacts['agents'];
}

async function planned(context: SparkToolContext, pieces: Pieces): Promise<Planned> {
  const { runProvider, ...parent } = await parentOf(context);
  const facts = await planFacts(context.deps.db, context.scope.workspaceId, parent.id).catch(
    (error: unknown) => {
      if (error instanceof PlanFactsError) throw new SparkToolError(error.message);
      throw error;
    },
  );
  if (runProvider && runProvider !== facts.parent.provider)
    throw new SparkToolError('The lead provider changed. Start a new turn before delegating.');
  const suggestionThreads = await suggestionThreadIds(context.deps.db, parent.id, pieces).catch(
    (error: unknown) => {
      if (error instanceof SuggestionError) throw new SparkToolError(error.message);
      throw error;
    },
  );
  const chosen = await withSuggesterChoices(
    context.deps.db,
    context.scope.workspaceId,
    pieces.map((piece) => ({ ...piece, task: storableText(redactText(piece.task)) })),
    facts.agents,
  );
  if (chosen.some((piece) => piece.tier && piece.model === undefined)) {
    const { db } = context.deps;
    const { workspaceId } = context.scope;
    const [choices, added] = await Promise.all([
      tierChoices(db, workspaceId),
      addedModels(db, workspaceId),
    ]);
    const now = new Date();
    for (const agent of facts.agents) {
      agent.tiers = providerDelegation(
        agent.id,
        agent.capabilities?.models ?? agent.models,
        choices.get(agent.id) ?? {},
        now,
        added.get(agent.id),
      ).slots;
    }
  }
  const plan = planThreads(chosen, { ...facts, suggestionThreads });
  if (plan.kind === 'refusal') throw new SparkToolError(plan.message);
  return {
    action: {
      action: 'start_threads',
      leadProvider: facts.parent.provider,
      parent,
      pieces: plan.pieces,
    },
    agents: facts.agents,
  };
}

function pieceLines({ action, agents }: Planned) {
  return action.pieces.map((piece) => ({
    title: piece.title,
    chat: piece.conversationId,
    project: piece.project.name,
    agent: piece.provider,
    model: piece.model,
    modelName: modelNameIn(
      agents.find((agent) => agent.id === piece.provider)?.models ?? [],
      piece.model,
    ),
    effort: piece.effort ?? AGENT_DEFAULT_EFFORT,
    mode: piece.agentMode,
    starts: threadPlacement(piece, action.pieces),
  }));
}

async function start(context: SparkToolContext, pieces: Pieces) {
  const plan = await planned(context, pieces);
  const { action } = plan;
  const { db } = context.deps;
  const run = actionRun(context.scope);
  const refusal = await deviceRefusal(db, context.scope.workspaceId, run.runId, action);
  if (refusal) {
    auditAction(run, action, { outcome: 'refused', reason: refusal });
    throw new SparkToolError(refusal);
  }
  const pairs = delegationPairs(action);
  const needsConsent = !(await providerConsent(db, context.scope.workspaceId, pairs));
  const canRemember = pairs.every(
    (pair) => !pair.split('>').some((id) => id === 'custom' || id === 'acp'),
  );
  const result = await proposeAction(context, action, {
    sendsTo: null,
    declineName: 'Discard',
    ...(needsConsent
      ? {
          alwaysAsk: true,
          options: [
            { optionId: SPARK_ACTION_OPTION.confirm, name: 'Allow once', kind: 'allow_once' },
            ...(canRemember
              ? [
                  {
                    optionId: REMEMBER_PROVIDERS,
                    name: 'Always allow',
                    kind: 'allow_always' as const,
                  },
                ]
              : []),
            { optionId: SPARK_ACTION_OPTION.decline, name: 'Discard', kind: 'reject_once' },
          ],
        }
      : {}),
  });
  return {
    pieces: pieceLines(plan),
    ...result,
    ...(result.outcome === 'done' ? { next: STARTED_NEXT } : {}),
  };
}

export const threadsTool = sparkTool({
  name: 'spark_threads',
  title: 'Start threads',
  needs: 'threads',
  acts: true,
  description:
    'Start threads (chats with own worktree, branch and PR) when work needs its own PR, touches separate files or can run while the user keeps talking; do small edits here. Honor “do it here” and “make that a thread”. One at a time is fine; say why briefly. Copies this chat’s agent, model, effort, mode and autonomy unless set; never a higher mode. Use agent for a connected provider, tier for its saved light/medium/heavy model or model for an explicit override. The task is your text, not the user’s; copy their publishing limits (no push, no PR) into it. Runs now or after a card. Reports come back; don’t poll.',
  input: {
    pieces: z
      .array(
        threadPieceSchema.extend({
          stackedOn: threadPieceSchema.shape.stackedOn.describe('Title of the piece it builds on.'),
          startsAfter: threadPieceSchema.shape.startsAfter.describe('Titles to wait for.'),
          suggestion: z.string().optional().describe('Suggested thread id.'),
          doneWhen: z.string().trim().min(1).max(500).describe('Pass or fail check.'),
          proof: z.string().trim().min(1).max(500).describe('Evidence for its report.'),
        }),
      )
      .min(1),
  },
  run: (args, context) => start(context, withDoneChecks(args.pieces)),
});
