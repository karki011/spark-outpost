import { z } from 'zod';
import {
  delegationTierSchema,
  gatedProviderIdSchema,
  providerName,
  DELEGATION_TIER_LABELS,
  SPARK_ASSIGNMENTS_MAX,
  type ExpandedStep,
  type SparkAssignment,
} from '@spark-outpost/contracts';
import { connectedProviders } from '../../crew-flows/step-agent-deps.ts';
import { assignFacts, pickModel, type AssignFacts } from '../../crew-flows/assigned-settings.ts';
import { runnableWorkflow } from '../../crew-flows/runnable.ts';
import { workflowStore } from '../../crew-flows/workflow-store.ts';
import { gatedChatSettings } from '../../persistence/chat-settings.ts';
import { SparkToolError, type SparkToolContext } from '../tool.ts';

export const assignInput = z
  .array(
    z.object({
      spark: z.string().trim().min(1).max(100),
      provider: gatedProviderIdSchema.optional(),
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
  stepProviders?: readonly string[];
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
  const steps = runnable.workflow.steps;
  const used = new Set(steps.map((step) => step.sparkId));
  return teammates
    .filter((teammate) => used.has(teammate.id))
    .map((teammate) => ({ ...teammate, stepProviders: overrideProviders(steps, teammate.id) }));
}

function overrideProviders(steps: readonly ExpandedStep[], sparkId: string): string[] {
  const named = steps
    .filter((step) => step.sparkId === sparkId)
    .flatMap((step) => {
      const layer = (step.agents ?? []).find((entry) => entry.agent.provider !== undefined);
      return layer?.agent.provider ? [layer.agent.provider] : [];
    });
  return [...new Set(named)];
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
  return (await gatedChatSettings(context.deps.db, conversationId)).provider;
}

function stepProviders(
  spark: Teammate,
  fallback: string | null,
  connected: ReadonlySet<string>,
): string[] {
  if (spark.stepProviders && spark.stepProviders.length > 0) return [...spark.stepProviders];
  if (spark.provider && (spark.provider === fallback || connected.has(spark.provider))) {
    return [spark.provider];
  }
  return fallback ? [fallback] : [];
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
  const connected = await connectedProviders(context.deps.db, context.scope.workspaceId);
  const assignments: SparkAssignment[] = [];
  for (const entry of args) {
    const spark = sparkNamed(used, entry.spark);
    if (!entry.tier && !entry.model && !entry.provider) {
      throw new SparkToolError(`${spark.name}: give an agent, a tier or a model.`);
    }
    if (entry.provider && !connected.has(entry.provider)) {
      throw new SparkToolError(`${providerName(entry.provider)} isn't set up on this Mac.`);
    }
    const providers = entry.provider ? [entry.provider] : stepProviders(spark, fallback, connected);
    for (const provider of entry.tier || entry.model ? providers : []) {
      const facts = await assignFacts(context.deps.db, context.scope.workspaceId, provider);
      if (!pickModel(entry, facts)) {
        throw new SparkToolError(`${spark.name} runs on ${provider}. ${choices(facts)}.`);
      }
    }
    assignments.push({
      sparkId: spark.id,
      name: spark.name,
      ...(entry.provider ? { provider: entry.provider } : {}),
      ...(entry.tier ? { tier: entry.tier } : {}),
      ...(entry.model ? { model: entry.model } : {}),
      ...(entry.effort ? { effort: entry.effort } : {}),
    });
  }
  return assignments;
}
