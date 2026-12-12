import {
  gatedProviderIdSchema,
  workflowAgentProblems,
  type AgentModels,
  type Workflow,
  type WorkflowProblem,
} from '@spark-outpost/contracts';
import { getCapabilities } from '../persistence/chat-settings.ts';
import type { Queryable } from '../persistence/db.ts';

export const NO_AGENT_MODELS: AgentModels = { models: () => [] };

export async function agentModelsFor(db: Queryable, workspaceId: string): Promise<AgentModels> {
  const lists = new Map<string, readonly { id: string; label: string }[]>();
  for (const provider of gatedProviderIdSchema.options) {
    const capabilities = await getCapabilities(db, workspaceId, provider).catch(() => null);
    lists.set(provider, capabilities?.models ?? []);
  }
  return { models: (provider) => lists.get(provider) ?? [] };
}

export function agentWorkflowProblems(workflow: Workflow, models: AgentModels): WorkflowProblem[] {
  return workflowAgentProblems(workflow, models).map((problem) => ({
    kind: 'agent',
    stepId: problem.stepId,
    text: problem.text,
  }));
}
