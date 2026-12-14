import { z } from 'zod';
import {
  CREW_EDIT_ALLOW_LABEL,
  CREW_EDIT_DENY_LABEL,
  CREW_SIMILAR_MAX,
  SPARK_ACTION_OPTION,
  SPARK_INSTRUCTIONS_FILE,
  type ApprovalOption,
  type CrewEditAction,
  type CrewSimilar,
  type Teammate,
} from '@spark-outpost/contracts';
import { workflowStore } from '../../crew-flows/workflow-store.ts';
import { planSparkEdit, type CrewFileInput, type CrewProblem } from '../../crew/crew-edit-plan.ts';
import { crewSparks, skillCandidates, sparkCandidates } from '../../crew/crew-view.ts';
import { crewSparksDir } from '../../crew/folders.ts';
import { similarTo } from '../../crew/similar.ts';
import { CREW_EDIT_REFUSALS, crewEditRefusal } from '../../crew/tool-offer.ts';
import {
  planWorkflowRemoval,
  planWorkflowSave,
  type WorkflowEditPlan,
} from '../../crew/workflow-edit-plan.ts';
import { withdrawOwnDrafts, workflowNameClash } from '../../crew/crew-drafts.ts';
import { listTeammates } from '../../persistence/teammates.ts';
import { agentModelsFor } from '../../crew-flows/agent-problems.ts';
import { modeCapProblems, newModes, raisedModeLabels } from '../../crew/workflow-modes.ts';
import { actionFacts } from '../actions/action-policy.ts';
import { assistantActs } from '../actions/ask-spark-limits.ts';
import { ASK_SPARK_ACTOR, actionRun } from '../actions/confirm.ts';
import { proposeCrewAction } from '../actions/crew-propose.ts';
import { rulesSession, type RulesSession } from '../actions/rules-edit-session.ts';
import { sparkTool, SparkToolError, type SparkToolContext } from '../tool.ts';
import { matchTeammate } from './teammates-tool.ts';

export const CREW_EDIT_TOOL = 'spark_crew_edit';

export const CREW_EDIT_OPTIONS: readonly ApprovalOption[] = [
  { optionId: SPARK_ACTION_OPTION.confirm, name: CREW_EDIT_ALLOW_LABEL, kind: 'allow_once' },
  { optionId: SPARK_ACTION_OPTION.decline, name: CREW_EDIT_DENY_LABEL, kind: 'reject_once' },
];

export const CREW_EDIT_USAGE =
  'Pass spark with files, remove (a skill) or removeFolder, or workflow, or remove alone (a workflow id), or withdraw alone.';

const PROBLEMS_MESSAGE =
  'Nothing was shown to the user. Fix these and call again (formats: spark_docs page crew-files).';

function problemsResult(problems: readonly CrewProblem[]) {
  return { outcome: 'problems', problems, message: PROBLEMS_MESSAGE };
}

function propose(context: SparkToolContext, action: CrewEditAction, alwaysAsk = false) {
  return proposeCrewAction(
    context,
    action,
    { options: CREW_EDIT_OPTIONS, audit: { floor: 'spark_crew' } },
    alwaysAsk,
  );
}

interface SparkEditArgs {
  spark: string;
  files: CrewFileInput[];
  remove: string | null;
  removeFolder: string | null;
}

async function editSpark(
  context: SparkToolContext,
  args: SparkEditArgs,
  teammates: readonly Teammate[],
  session: RulesSession,
) {
  const teammate = matchTeammate(teammates, args.spark);
  const sparksDir = crewSparksDir();
  const plan = await planSparkEdit(
    sparksDir,
    teammate.id,
    args.files,
    args.remove,
    args.removeFolder,
  );
  if (plan.problems.length > 0) return problemsResult(plan.problems);
  if (plan.files.length === 0) {
    return { outcome: 'unchanged', message: `${teammate.name} already has exactly that.` };
  }
  const crew = await crewSparks(sparksDir, teammates);
  const similar: CrewSimilar[] = plan.newSkills.flatMap((skill) =>
    similarTo(skill, skillCandidates(crew)),
  );
  const firstInstructions = plan.files.some(
    (file) => file.path === SPARK_INSTRUCTIONS_FILE && file.change === 'new',
  );
  if (firstInstructions) {
    similar.push(
      ...similarTo(
        { name: teammate.name, description: teammate.role },
        sparkCandidates(crew, teammate.id),
      ),
    );
  }
  return propose(context, {
    action: 'crew_edit',
    target: 'spark',
    id: teammate.id,
    name: teammate.name,
    files: plan.files,
    similar: similar.slice(0, CREW_SIMILAR_MAX),
    agent: session.agent,
    modeName: session.modeName,
  });
}

async function editWorkflow(
  context: SparkToolContext,
  plan: WorkflowEditPlan,
  session: RulesSession,
  saved: readonly { id: string; name: string }[],
) {
  if (plan.problems.length > 0) return problemsResult(plan.problems);
  if (!plan.file) return { outcome: 'unchanged', message: `${plan.name} already says that.` };
  const modes = newModes(plan.file.before, plan.file.after);
  const run = actionRun(context.scope);
  const own = run.scope.assistant
    ? 'asks'
    : (await actionFacts(context.deps.db, run.runId, 'crew_edit')).posture;
  const capped = modeCapProblems(modes, own);
  if (capped.length > 0) return problemsResult(capped);
  const raisesModes = await raisedModeLabels(context.deps.db, context.scope.workspaceId, modes);
  if (plan.file.change !== 'deleted') {
    const clash = await workflowNameClash(context.deps.db, {
      workspaceId: context.scope.workspaceId,
      conversationId: context.scope.conversationId ?? '',
      id: plan.id,
      name: plan.name,
      saved,
    });
    if (clash) throw new SparkToolError(clash);
  }
  return propose(
    context,
    {
      action: 'crew_edit',
      target: 'workflow',
      id: plan.id,
      name: plan.name,
      files: [plan.file],
      stages: plan.stages,
      similar: [],
      agent: session.agent,
      modeName: session.modeName,
      ...(raisesModes.length > 0 ? { raisesModes } : {}),
    },
    raisesModes.length > 0,
  );
}

interface EditArgs {
  spark?: string | undefined;
  files?: CrewFileInput[] | undefined;
  remove?: string | undefined;
  removeFolder?: string | undefined;
  workflow?: Record<string, unknown> | undefined;
  withdraw?: string[] | undefined;
}

async function withdraw(context: SparkToolContext, ids: string[]) {
  const { workspaceId, conversationId } = context.scope;
  const wanted = ids.length === 1 && ids[0] === 'all' ? 'all' : ids;
  const result = await withdrawOwnDrafts(context.deps.db, workspaceId, conversationId!, wanted);
  return {
    outcome: 'withdrawn',
    withdrawn: result.withdrawn,
    ...(result.notFound.length > 0
      ? {
          notFound: result.notFound,
          note: 'Only this chat’s own waiting drafts can be withdrawn. The user denies the others on the Sparks page.',
        }
      : {}),
  };
}

const ACTS_NAMES = { manual: 'Manual', act: 'Act' } as const;

async function proposingSession(
  context: SparkToolContext,
  runId: string,
): Promise<RulesSession | null> {
  const session = await rulesSession(context.deps.db, runId);
  if (!session || !context.scope.assistant) return session;
  const acts = await assistantActs(context.deps.db, context.scope.workspaceId);
  return { ...session, agent: ASK_SPARK_ACTOR, modeName: ACTS_NAMES[acts] };
}

async function edit(args: EditArgs, context: SparkToolContext) {
  const run = actionRun(context.scope);
  const { db } = context.deps;
  const refused = await crewEditRefusal(db, context.scope);
  if (refused) throw new SparkToolError(CREW_EDIT_REFUSALS[refused]);
  const session = await proposingSession(context, run.runId);
  if (!session) throw new SparkToolError(CREW_EDIT_REFUSALS.no_chat);
  if (args.withdraw !== undefined) {
    const others = args.spark ?? args.workflow ?? args.remove ?? args.removeFolder ?? args.files;
    if (others !== undefined) throw new SparkToolError(CREW_EDIT_USAGE);
    return withdraw(context, args.withdraw);
  }
  const teammates = await listTeammates(db, context.scope.workspaceId);
  const { spark, workflow } = args;
  const files = args.files ?? [];
  const remove = args.remove?.trim() || undefined;
  const removeFolder = args.removeFolder?.trim() || undefined;
  if (spark !== undefined) {
    if (workflow || (files.length === 0 && !remove && !removeFolder)) {
      throw new SparkToolError(CREW_EDIT_USAGE);
    }
    return editSpark(
      context,
      { spark, files, remove: remove ?? null, removeFolder: removeFolder ?? null },
      teammates,
      session,
    );
  }
  if (removeFolder || files.length > 0 || (workflow && remove) || (!workflow && !remove)) {
    throw new SparkToolError(CREW_EDIT_USAGE);
  }
  const store = workflowStore();
  const plan = workflow
    ? await planWorkflowSave(
        store,
        workflow,
        teammates,
        await agentModelsFor(db, context.scope.workspaceId),
      )
    : await planWorkflowRemoval(store, remove!, teammates);
  const saved = await store.list(new Set(teammates.map((teammate) => teammate.id)));
  return editWorkflow(context, plan, session, saved);
}

export const crewEditTool = sparkTool({
  name: CREW_EDIT_TOOL,
  needs: 'crew_edit',
  acts: true,
  title: 'Change a Spark’s files or a workflow',
  description:
    'One Spark’s files (SPARK.md, skills, scripts) or one workflow; formats: spark_docs crew-files. remove: a skill (with spark) or workflow id; withdraw: draft ids or ["all"]. Follows your mode.',
  input: {
    spark: z.string().optional(),
    files: z
      .array(z.object({ path: z.string(), text: z.string().nullable() }))
      .optional()
      .describe('text: whole file; null deletes it'),
    remove: z.string().optional(),
    removeFolder: z.string().optional(),
    workflow: z
      .record(z.string(), z.unknown())
      .optional()
      .describe('{id, name, steps: [{id, spark|workflow, prompt, dependsOn, join, onFailure}]}'),
    withdraw: z.array(z.string()).optional(),
  },
  run: (args, context) => edit(args, context),
});
