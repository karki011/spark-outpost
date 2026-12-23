import { workflowRunningInLane } from '../crew-flows/run-records.ts';
import { basename } from 'node:path';
import { builderChatScope } from '../crew-flows/builder-chat.ts';
import { delegationModelsFor } from '../delegation-tiers/load.ts';
import { chatWorktreeAt } from '../persistence/chat-worktrees.ts';
import { memoryDelivery, type MemoryDelivery } from '../memory/delivery.ts';
import { campTurnNote } from '../memory/camp/note.ts';
import { learnedTurnNote } from '../memory/learned/note.ts';
import type { Db, Queryable } from '../persistence/db.ts';
import { splitsIntoThreads } from '../threads/availability.ts';
import { campPromptScope } from '../persistence/camp-moves.ts';
import { openThreadLines } from '../threads/open-threads.ts';
import { sparkPreferences, type SparkPreferences } from '../persistence/setup.ts';
import { currentBranch } from '../projects/chat-worktrees.ts';
import { isGitWorkTree } from '../projects/snapshot.ts';
import { remotes } from '../ship/git.ts';
import { PREPARING_NOTE } from '../orchestration/deps-audit.ts';
import type { DependencyJobs } from '../projects/dependency-jobs.ts';
import type { TurnDeps } from './agent-turn.ts';
import {
  chatPromptParts,
  chatTurnNote,
  type ChatPromptFacts,
  type ChatPromptProject,
  type ChatTurnFacts,
} from './chat-prompt.ts';
import { campCheckRecipes } from './camp-check-recipe.ts';
import type { RunInput } from './run-input.ts';
import { savedSignIns } from './saved-sign-ins.ts';
import { slackcliNote } from './chat-prompt-text.ts';
import { sessionSpark } from './turn-facts.ts';

async function projectFacts(db: Queryable, input: RunInput): Promise<ChatPromptProject | null> {
  const folder = input.projectRoots[0];
  if (!folder || input.chatFolder) return null;
  const worktree = await chatWorktreeAt(db, folder);
  const [found, gitRepo] = await Promise.all([
    remotes(folder).catch(() => []),
    isGitWorkTree(folder),
  ]);
  return {
    folder,
    branch: worktree?.branch ?? (await currentBranch(folder).catch(() => null)),
    repo: basename(worktree?.repoRoot ?? folder),
    place: worktree ? 'worktree' : 'checkout',
    linkedRepos: input.projectRoots.slice(1).map((root) => basename(root)),
    hasRemote: found.length > 0,
    gitRepo,
  };
}

export async function chatPromptFacts(
  db: Queryable,
  input: RunInput,
  known?: SparkPreferences,
): Promise<ChatPromptFacts & { projectId: string | null }> {
  const conversationId = input.identity.threadId;
  const [project, prefs, builderChat, threadsTool, delegationModels, scope] = await Promise.all([
    projectFacts(db, input),
    known ?? sparkPreferences(db, input.workspaceId),
    builderChatScope(db, conversationId),
    splitsIntoThreads(db, conversationId),
    delegationModelsFor(db, input.workspaceId, input.provider),
    campPromptScope(db, conversationId),
  ]);
  return {
    project,
    threadsTool: threadsTool && input.workflowStarted !== true,
    projectId: scope.projectId,
    movesToCamp: scope.offersMove && !builderChat && input.workflowStarted !== true,
    level: input.workflowStarted ? 'hands-off' : input.level,
    asksWithTool: input.mode === 'do' && input.plansFirst !== true,
    ...(builderChat ? { builderChat } : {}),
    customInstructions: prefs.agentInstructions ?? null,
    aboutMe: prefs.aboutMe ?? [],
    delegationModels,
  };
}

export function isTaskTurn(input: Pick<RunInput, 'chatAsk'>): boolean {
  return input.chatAsk?.kind === 'task';
}

const ACTIVE = `('queued', 'running', 'awaiting_approval')`;

async function roundRunning(db: Queryable, input: RunInput) {
  if (input.parentRunId !== null || input.followUpLane) return null;
  const { rows } = await db.query<NonNullable<ChatTurnFacts['roundRunning']>>(
    `SELECT w.number, w.rounds AS round, COALESCE(w.doing, '') AS doing,
       CASE WHEN w.work_path <> w.work_root THEN w.branch END AS apart
     FROM pr_watches w
     JOIN runs r ON r.id = w.round_run_id
     WHERE w.conversation_id = $1 AND w.phase = 'fixing' AND r.status IN ${ACTIVE}
     ORDER BY r.created_at DESC LIMIT 1`,
    [input.identity.threadId],
  );
  return rows[0] ?? null;
}

async function workflowRunning(
  db: Queryable,
  input: RunInput,
): Promise<ChatTurnFacts['workflowRunning']> {
  if (input.parentRunId !== null || input.followUpLane) return null;
  return workflowRunningInLane(db, input.identity.threadId);
}

async function openThreads(db: Queryable, input: RunInput): Promise<string[]> {
  if (input.parentRunId !== null || input.followUpLane) return [];
  return openThreadLines(db, input.identity.threadId);
}

export function chatTurnNoteFor(
  input: RunInput,
  facts: ChatPromptFacts,
  round: ChatTurnFacts['roundRunning'] = null,
  workflowRunning: ChatTurnFacts['workflowRunning'] = null,
  openThreads: readonly string[] = [],
  signIns: ChatTurnFacts['signIns'] = [],
  checkRecipes: ChatTurnFacts['checkRecipes'] = [],
): string | null {
  return chatTurnNote({
    project: facts.project,
    followUpRound: input.followUpRound === true,
    taskTurn: isTaskTurn(input),
    roundRunning: round,
    workflowRunning,
    openThreads,
    signIns,
    checkRecipes,
  });
}

function learnedNoteFor(db: Db, input: RunInput): Promise<string> {
  const { parentRunId, role, followUpLane } = input;
  if (parentRunId !== null || role !== null || followUpLane) return Promise.resolve('');
  return learnedTurnNote(db, {
    workspaceId: input.workspaceId,
    request: input.userRequest,
    spark: () => sessionSpark(db, input),
  });
}

export async function withChatPrompt<
  Deps extends Pick<TurnDeps, 'db' | 'providers' | 'browserPane' | 'slackcli'> & {
    dependencies?: Pick<DependencyJobs, 'running'>;
  },
>(
  deps: Deps,
  input: RunInput,
  prefs?: SparkPreferences,
): Promise<Deps & Pick<TurnDeps, 'memoryDelivery'>> {
  const provider = deps.providers.get(input.provider);
  if (!provider || input.assistant) return deps;
  const [facts, round, workflow, threads, learned, signIns, recipe, slackcli] = await Promise.all([
    chatPromptFacts(deps.db, input, prefs),
    roundRunning(deps.db, input),
    workflowRunning(deps.db, input),
    openThreads(deps.db, input),
    learnedNoteFor(deps.db, input),
    savedSignIns(deps.db, input, deps.browserPane === true).catch(() => []),
    campCheckRecipes(deps.db, input.identity.threadId).catch(() => []),
    deps.slackcli?.() ?? null,
  ]);
  const camp = await campTurnNote(deps.db, input, learned);
  const block = chatPromptParts(facts);
  const note = chatTurnNoteFor(input, facts, round, workflow, threads, signIns, recipe);
  let delivery: MemoryDelivery | null = null;
  const providers = new Map(deps.providers);
  providers.set(input.provider, {
    name: provider.name,
    run: (turn) => {
      const spark = turn.spark ? { ...turn.spark, chatPrompt: block.text } : turn.spark;
      const slack = slackcli ? slackcliNote(slackcli) : null;
      const folder = input.projectRoots[0] ?? '';
      const preparing = deps.dependencies?.running(folder) ? PREPARING_NOTE : null;
      const turnPreamble = [note, preparing, slack, learned, camp.text, turn.turnPreamble]
        .filter(Boolean)
        .join('\n\n');
      delivery = memoryDelivery(
        spark ? block.aboutMe : '',
        spark?.sparkMemory,
        learned,
        camp,
        facts.projectId,
      );
      return provider.run({
        ...turn,
        ...(spark ? { spark } : {}),
        ...(turnPreamble ? { turnPreamble } : {}),
      });
    },
  });
  return { ...deps, providers, memoryDelivery: () => delivery };
}
