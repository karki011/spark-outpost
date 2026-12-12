import { crewDecision } from '../../crew/crew-path.ts';
import {
  pendingCrewCards,
  replaceDrafts,
  replacesDraft,
  type CrewAction,
} from '../../crew/crew-drafts.ts';
import type { SparkToolContext } from '../tool.ts';
import { actionRun, proposeAction, type ProposeOptions } from './confirm.ts';

export async function proposeCrewAction(
  context: SparkToolContext,
  action: CrewAction,
  options: Omit<ProposeOptions, 'path' | 'observed' | 'alwaysAsk' | 'decide'> = {},
  alwaysAsk = false,
) {
  const run = actionRun(context.scope);
  const { db } = context.deps;
  const { workspaceId, conversationId } = run.scope;
  const before = conversationId
    ? (await pendingCrewCards(db, workspaceId, conversationId))
        .filter((card) => replacesDraft(card.action, action))
        .map((card) => card.id)
    : [];
  const result = await proposeAction(context, action, {
    ...options,
    ...(run.scope.assistant
      ? { path: 'confirm' as const }
      : {
          decide: async () => {
            const decided = await crewDecision(
              db,
              run.runId,
              run.scope.observations,
              action.action,
            );
            return alwaysAsk ? { ...decided, path: 'confirm' as const } : decided;
          },
        }),
  });
  const replaced = await replaceDrafts(db, before);
  return replaced > 0 ? { ...result, replacedDrafts: replaced } : result;
}
