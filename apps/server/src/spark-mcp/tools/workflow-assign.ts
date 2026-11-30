import { z } from 'zod';
import {
  delegationTierSchema,
  DELEGATION_TIER_LABELS,
  SPARK_ASSIGNMENTS_MAX,
  type SparkAssignment,
} from '@spark-outpost/contracts';
import { assignFacts, pickModel, type AssignFacts } from '../../crew-flows/assigned-settings.ts';
import { runnableWorkflow } from '../../crew-flows/runnable.ts';
import { workflowStore } from '../../crew-flows/workflow-store.ts';
import { resolveChatSettings } from '../../persistence/chat-settings.ts';
import { SparkToolError, type SparkToolContext } from '../tool.ts';

export const assignInput = z
  .array(
    z.object({
      spark: z.string().trim().min(1).max(100),
      tier: delegationTierSchema.optional(),
      model: z.string().trim().min(1).max(200).optional(),
      effort: z.string().trim().min(1).max(40).optional(),
    }),
  )
  .max(SPARK_ASSIGNMENTS_MAX)
  .optional();

interface Teammate {
  id: string;
  name: string;
  provider: string | null;
}

type AssignArgs = NonNullable<z.infer<typeof assignInput>>;

function sameText(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function choices(facts: AssignFacts): string {
  const tiers = facts.tiers.map((tier) => DELEGATION_TIER_LABELS[tier.tier]);
  const models = facts.models.map((model) => model.id);
  return [`Tiers: ${tiers.join(', ') || 'none set'}`, `Models: ${models.join(', ') || 'any'}`].join(
    '. ',
  );
}

async function stepSparks(workflowId: string, teammates: readonly Teammate[]): Promise<Teammate[]> {
  const store = workflowStore();
  const flow = (await store.read(workflowId))?.workflow;
  if (!flow) throw new SparkToolError(`There is no workflow called ${workflowId}.`);
  const ids = new Set(teammates.map((teammate) => teammate.id));
  const runnable = await runnableWorkflow(store, flow, ids);
  if (!runnable.workflow) throw new SparkToolError(runnable.problems[0].text);
  const used = new Set(runnable.workflow.steps.map((step) => step.sparkId));
  return teammates.filter((teammate) => used.has(teammate.id));
}

function sparkNamed(used: readonly Teammate[], wanted: string): Teammate {
  const found = used.find((teammate) => teammate.id === wanted || sameText(teammate.name, wanted));
  if (found) return found;
  const names = used.map((teammate) => teammate.name).join(', ');
  throw new SparkToolError(`${wanted} is not a Spark in this job. Sparks: ${names}.`);
}

async function chatProvider(context: SparkToolContext): Promise<string | null> {
  const { conversationId } = context.scope;
  if (!conversationId) return null;
  return (await resolveChatSettings(context.deps.db, conversationId)).provider;
}

async function connectedProviders(context: SparkToolContext): Promise<Set<string>> {
  const { rows } = await context.deps.db.query<{ provider: string }>(
    `SELECT provider FROM provider_connections
     WHERE workspace_id = $1 AND disconnected_at IS NULL`,
    [context.scope.workspaceId],
  );
  return new Set(rows.map((row) => row.provider));
}

function stepProvider(
  spark: Teammate,
  fallback: string | null,
  connected: ReadonlySet<string>,
): string | null {
  if (spark.provider && (spark.provider === fallback || connected.has(spark.provider))) {
    return spark.provider;
  }
  return fallback;
}

export function findSpark(teammates: readonly Teammate[], wanted: string): Teammate {
  const found = teammates.find(
    (teammate) => teammate.id === wanted || sameText(teammate.name, wanted),
  );
  if (found) return found;
  const names = teammates.map((teammate) => teammate.name).join(', ') || 'none';
  throw new SparkToolError(`No Spark called ${wanted}. Sparks: ${names}.`);
}

export async function workflowSparks(
  workflowId: string,
  teammates: readonly Teammate[],
): Promise<Teammate[]> {
  return stepSparks(workflowId, teammates);
}

export async function sparkAssignments(
  context: SparkToolContext,
  used: readonly Teammate[],
  args: AssignArgs | undefined,
): Promise<SparkAssignment[]> {
  if (!args || args.length === 0) return [];
  const fallback = await chatProvider(context);
  const connected = await connectedProviders(context);
  const assignments: SparkAssignment[] = [];
  for (const entry of args) {
    const spark = sparkNamed(used, entry.spark);
    if (!entry.tier && !entry.model) {
      throw new SparkToolError(`${spark.name}: give a tier or a model.`);
    }
    const provider = stepProvider(spark, fallback, connected);
    if (provider) {
      const facts = await assignFacts(context.deps.db, context.scope.workspaceId, provider);
      if (!pickModel(entry, facts)) {
        throw new SparkToolError(`${spark.name} runs on ${provider}. ${choices(facts)}.`);
      }
    }
    assignments.push({
      sparkId: spark.id,
      name: spark.name,
      ...(entry.tier ? { tier: entry.tier } : {}),
      ...(entry.model ? { model: entry.model } : {}),
      ...(entry.effort ? { effort: entry.effort } : {}),
    });
  }
  return assignments;
}
