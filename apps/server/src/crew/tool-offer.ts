import { childRun, spokenRun } from '../mac-control/offered.ts';
import type { Queryable } from '../persistence/db.ts';
import type { RulesRefusedRun, RulesRunScope } from '../spark-mcp/actions/rules-edit-session.ts';

export type CrewReadRefusedRun = 'child' | 'voice';
export type CrewEditRefusedRun = Exclude<RulesRefusedRun, 'remote'>;

export async function crewReadRefusal(
  db: Queryable,
  scope: Pick<RulesRunScope, 'runId' | 'conversationId'>,
): Promise<CrewReadRefusedRun | null> {
  if (!scope.runId) return null;
  if (await childRun(db, scope.runId)) return 'child';
  if (await spokenRun(db, scope.runId)) return 'voice';
  return null;
}

export async function crewEditRefusal(
  db: Queryable,
  scope: RulesRunScope,
): Promise<CrewEditRefusedRun | null> {
  if (scope.assistant) return 'assistant';
  if (scope.readOnly) return 'read_only';
  if (!scope.conversationId || !scope.runId) return 'no_chat';
  if (await childRun(db, scope.runId)) return 'child';
  if (await spokenRun(db, scope.runId)) return 'voice';
  return null;
}

export const CREW_READ_REFUSALS: Record<CrewReadRefusedRun, string> = {
  child: 'A Spark handed a job or working a workflow step does not read the crew.',
  voice: 'Sparks and workflows are not read for a spoken message. Type it instead.',
};

export const CREW_EDIT_REFUSALS: Record<CrewEditRefusedRun, string> = {
  voice: 'Sparks and workflows are never changed from a spoken message. Type it instead.',
  child: 'Only the chat’s own turn can ask to change a Spark or a workflow.',
  assistant: 'Ask Spark does not change Sparks or workflows. Ask in a chat.',
  read_only: 'This turn is read-only, so it cannot change a Spark or a workflow.',
  no_chat: 'Sparks and workflows change only from a chat turn.',
};

export const CREW_HOW_TO: Record<CrewReadRefusedRun, string> = {
  child:
    'spark_crew and spark_crew_edit (only in the chat’s own turn, not a Spark’s job or a workflow step)',
  voice: 'spark_crew and spark_crew_edit (never for a spoken message; type it)',
};
