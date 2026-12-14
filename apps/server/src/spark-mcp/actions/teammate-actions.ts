import { z } from 'zod';
import {
  faceFromName,
  gatedProviderIdSchema,
  teammateFaceSchema,
  teammateInstructionsSchema,
  teammateLevelSchema,
  teammateNameSchema,
  teammateRoleSchema,
  type SparkAction,
  type Teammate,
  type UpdateTeammateRequest,
} from '@spark-outpost/contracts';
import { crewSparks, sparkCandidates } from '../../crew/crew-view.ts';
import { crewSparksDir } from '../../crew/folders.ts';
import { similarTo } from '../../crew/similar.ts';
import { followLeaderSettings } from '../../persistence/camp-leader.ts';
import { activeConnection } from '../../persistence/setup.ts';
import { sparkNameClash } from '../../crew/crew-drafts.ts';
import { CREW_EDIT_REFUSALS, crewEditRefusal } from '../../crew/tool-offer.ts';
import { workflowStore } from '../../crew-flows/workflow-store.ts';
import { closeTeammateSessions, followTeammateSettings } from '../../persistence/teammate-chats.ts';
import {
  createTeammate,
  deleteTeammate,
  listTeammates,
  updateTeammate,
} from '../../persistence/teammates.ts';
import { listProjects } from '../../projects/projects.ts';
import { sparkTool, SparkToolError, type SparkToolContext } from '../tool.ts';
import { matchTeammate } from '../tools/teammates-tool.ts';
import { proposeCrewAction } from './crew-propose.ts';
import type { Performed } from './performed.ts';

const CARD_NOTE = 'Follows your mode; resend replaces your draft.';

const fieldsInput = {
  role: teammateRoleSchema.optional(),
  face: teammateFaceSchema.nullable().optional().describe('null = drawn from the name.'),
  provider: gatedProviderIdSchema.nullable().optional().describe('null = default.'),
  model: z.string().trim().min(1).nullable().optional(),
  agentMode: z.string().trim().min(1).nullable().optional(),
  autonomy: teammateLevelSchema.nullable().optional().describe('Automatic or Full auto → PR.'),
  instructions: teammateInstructionsSchema.optional().describe('The whole SPARK.md.'),
  projects: z.array(z.string().trim().min(1)).max(8).optional().describe('Names or ids.'),
};

type Fields = z.output<z.ZodObject<typeof fieldsInput>>;
type ProjectRef = { id: string; name: string };

async function resolveProjects(context: SparkToolContext, references: readonly string[]) {
  const projects = await listProjects(context.deps.db, context.scope.workspaceId);
  return references.map((reference): ProjectRef => {
    const wanted = reference.toLowerCase();
    const found = projects.find(
      (project) => project.id === wanted || project.name.toLowerCase() === wanted,
    );
    if (!found) throw new SparkToolError(`No camp called ${reference}.`);
    return { id: found.id, name: found.name };
  });
}

async function assertConnected(context: SparkToolContext, provider: string | null) {
  const parsed = gatedProviderIdSchema.safeParse(provider);
  if (!parsed.success) return;
  if (await activeConnection(context.deps.db, context.scope.workspaceId, parsed.data)) return;
  throw new SparkToolError(`Connect ${parsed.data} before giving it to a Spark.`);
}

async function assertMayChange(context: SparkToolContext) {
  if (context.scope.assistant) return;
  const refused = await crewEditRefusal(context.deps.db, context.scope);
  if (refused) throw new SparkToolError(CREW_EDIT_REFUSALS[refused]);
}

async function assertNameFree(context: SparkToolContext, name: string, teammateId?: string) {
  const clash = await sparkNameClash(context.deps.db, {
    workspaceId: context.scope.workspaceId,
    conversationId: context.scope.conversationId ?? '',
    name,
    teammateId,
  });
  if (clash) throw new SparkToolError(clash);
}

async function create(context: SparkToolContext, args: Fields & { name: string }) {
  await assertMayChange(context);
  await assertConnected(context, args.provider ?? null);
  const existing = await listTeammates(context.deps.db, context.scope.workspaceId);
  await assertNameFree(context, args.name);
  const action: SparkAction = {
    action: 'create_teammate',
    name: args.name,
    role: args.role ?? '',
    face: args.face ?? faceFromName(args.name),
    faceAuto: !args.face,
    provider: args.provider ?? null,
    model: args.model ?? null,
    agentMode: args.agentMode ?? null,
    level: args.autonomy ?? null,
    instructions: args.instructions ?? '',
    projects: await resolveProjects(context, args.projects ?? []),
    similar: similarTo(
      { name: args.name, description: args.role ?? '' },
      sparkCandidates(await crewSparks(crewSparksDir(), existing), null),
    ),
  };
  return proposeCrewAction(context, action);
}

type ActionOf<Name extends SparkAction['action']> = Extract<SparkAction, { action: Name }>;

export async function performCreateTeammate(
  context: SparkToolContext,
  action: ActionOf<'create_teammate'>,
): Promise<Performed> {
  const created = await createTeammate(context.deps.db, context.scope.workspaceId, {
    name: action.name,
    role: action.role,
    face: action.faceAuto ? null : action.face,
    provider: action.provider,
    model: action.model,
    effort: null,
    agentMode: action.agentMode,
    level: action.level,
    instructions: action.instructions,
    projectIds: action.projects.map((project) => project.id),
  });
  return { message: `Added ${created.name} to Sparks.`, url: null, output: { id: created.id } };
}

function changesOf(current: Teammate, args: Fields & { name?: string | undefined }) {
  const update: UpdateTeammateRequest = {};
  if (args.name !== undefined && args.name !== current.name) update.name = args.name;
  if (args.role !== undefined && args.role !== current.role) update.role = args.role;
  const picked = current.faceAuto ? null : current.face;
  if (args.face !== undefined && JSON.stringify(args.face) !== JSON.stringify(picked)) {
    update.face = args.face;
  }
  if (args.provider !== undefined && args.provider !== current.provider) {
    update.provider = args.provider;
  }
  if (args.model !== undefined && args.model !== current.model) update.model = args.model;
  if (args.agentMode !== undefined && args.agentMode !== current.agentMode) {
    update.agentMode = args.agentMode;
  }
  if (args.autonomy !== undefined && args.autonomy !== current.level) update.level = args.autonomy;
  if (args.instructions !== undefined && args.instructions !== current.instructions) {
    update.instructions = args.instructions;
  }
  return update;
}

function faceAfter(current: Teammate, changes: UpdateTeammateRequest) {
  const faceAuto = changes.face === undefined ? current.faceAuto : changes.face === null;
  const picked = changes.face ?? current.face;
  return { faceAuto, face: faceAuto ? faceFromName(changes.name ?? current.name) : picked };
}

async function update(
  context: SparkToolContext,
  args: Fields & { spark: string; name?: string | undefined },
) {
  await assertMayChange(context);
  const { db } = context.deps;
  const { workspaceId } = context.scope;
  const current = matchTeammate(await listTeammates(db, workspaceId), args.spark);
  const changes = changesOf(current, args);
  const projects = args.projects ? await resolveProjects(context, args.projects) : null;
  const projectIds = projects?.map((project) => project.id);
  if (projectIds && projectIds.join() !== current.projectIds.join()) {
    changes.projectIds = projectIds;
  }
  if (Object.keys(changes).length === 0) throw new SparkToolError('Nothing would change.');
  if (changes.name !== undefined) await assertNameFree(context, changes.name, current.id);
  await assertConnected(context, changes.provider ?? null);
  const names = new Map((await listProjects(db, workspaceId)).map((p) => [p.id, p.name]));
  const action: SparkAction = {
    action: 'update_teammate',
    teammateId: current.id,
    name: changes.name ?? current.name,
    role: changes.role ?? current.role,
    ...faceAfter(current, changes),
    provider: changes.provider === undefined ? current.provider : changes.provider,
    model: changes.model === undefined ? current.model : changes.model,
    agentMode: changes.agentMode === undefined ? current.agentMode : changes.agentMode,
    level: changes.level === undefined ? current.level : changes.level,
    instructions: changes.instructions ?? current.instructions,
    projects: projects ?? current.projectIds.map((id) => ({ id, name: names.get(id) ?? 'Camp' })),
    changed: Object.keys(changes),
    ...(changes.instructions === undefined ? {} : { instructionsBefore: current.instructions }),
  };
  return proposeCrewAction(context, action);
}

const CHANGEABLE = [
  'name',
  'role',
  'face',
  'provider',
  'model',
  'agentMode',
  'level',
  'instructions',
] as const;

function changesFrom(action: ActionOf<'update_teammate'>): UpdateTeammateRequest {
  const changed = new Set(action.changed);
  const update: Record<string, unknown> = {};
  for (const field of CHANGEABLE) if (changed.has(field)) update[field] = action[field];
  if (changed.has('face') && action.faceAuto) update.face = null;
  if (changed.has('projectIds')) update.projectIds = action.projects.map((project) => project.id);
  return update as UpdateTeammateRequest;
}

export async function performUpdateTeammate(
  context: SparkToolContext,
  action: ActionOf<'update_teammate'>,
): Promise<Performed> {
  const { db } = context.deps;
  const { workspaceId } = context.scope;
  const changes = changesFrom(action);
  const saved = await updateTeammate(db, workspaceId, action.teammateId, changes);
  if (changes.name !== undefined || changes.role !== undefined || changes.instructions) {
    await closeTeammateSessions(db, workspaceId, action.teammateId);
  }
  await followTeammateSettings(db, workspaceId, saved, changes);
  await followLeaderSettings(db, workspaceId, saved, changes);
  return {
    message: `Saved ${saved.name}.`,
    url: null,
    output: { id: saved.id, changed: Object.keys(changes) },
  };
}

async function assertNotInWorkflow(teammates: readonly Teammate[], id: string, name: string) {
  const flows = await workflowStore().list(new Set(teammates.map((teammate) => teammate.id)));
  const using = flows.filter((flow) =>
    flow.stages.some((stage) => stage.some((step) => step.sparkId === id)),
  );
  if (using.length === 0) return;
  const names = using.map((flow) => flow.name).join(', ');
  throw new SparkToolError(
    `${name} is a step in ${names}. Change or delete those workflows first.`,
  );
}

async function remove(context: SparkToolContext, spark: string) {
  await assertMayChange(context);
  const { db } = context.deps;
  const teammates = await listTeammates(db, context.scope.workspaceId);
  const current = matchTeammate(teammates, spark);
  await assertNotInWorkflow(teammates, current.id, current.name);
  const action: SparkAction = {
    action: 'delete_teammate',
    teammateId: current.id,
    name: current.name,
    role: current.role,
    face: current.face,
  };
  return proposeCrewAction(context, action);
}

export async function performDeleteTeammate(
  context: SparkToolContext,
  action: ActionOf<'delete_teammate'>,
): Promise<Performed> {
  const { db } = context.deps;
  const { workspaceId } = context.scope;
  await assertNotInWorkflow(await listTeammates(db, workspaceId), action.teammateId, action.name);
  await closeTeammateSessions(db, workspaceId, action.teammateId);
  await deleteTeammate(db, workspaceId, action.teammateId);
  return {
    message: `Deleted the ${action.name} Spark and its files.`,
    url: null,
    output: { id: action.teammateId },
  };
}

export const createTeammateTool = sparkTool({
  name: 'spark_create_spark',
  title: 'Add a Spark (named teammate)',
  acts: true,
  description: 'Add a Spark (unique name). ' + CARD_NOTE,
  input: { name: teammateNameSchema, ...fieldsInput },
  run: (args, context) => create(context, args),
});

export const updateTeammateTool = sparkTool({
  name: 'spark_update_spark',
  title: 'Change or delete a Spark',
  acts: true,
  description: 'Change a Spark (fields passed) or delete: true. ' + CARD_NOTE,
  input: {
    spark: z.string().trim().min(1).max(100),
    name: teammateNameSchema.optional(),
    ...fieldsInput,
    delete: z.boolean().optional(),
  },
  run: ({ delete: deleting, ...args }, context) =>
    deleting ? remove(context, args.spark) : update(context, args),
});
