import { sparkChatLink, type AskSparkAction } from '@spark-outpost/contracts';
import { resolveRunTarget } from '../../api/run-target.ts';
import { startSparkJob } from '../../crew-flows/start-run.ts';
import { workflowStore } from '../../crew-flows/workflow-store.ts';
import { nameKey } from '../../crew/crew-drafts.ts';
import type { Queryable } from '../../persistence/db.ts';
import { SparkToolError, type SparkToolContext } from '../tool.ts';
import { ASK_SPARK_REFUSALS } from './ask-spark-limits.ts';
import type { Performed } from './performed.ts';

export const HANDOFF_REFUSALS = {
  incomplete: 'This card is missing its Spark or its request. Ask again.',
  chatGone: 'That chat no longer exists.',
  place:
    'Say where the job runs: chat (an existing chat the user named) or project (a camp, for a new chat), not both.',
} as const;

const HANDOFF_REPLY_STAYS =
  'Its reply stays in the run and goes to no chat’s agent: open the run under Sparks → Runs';

export interface NamedSpark {
  id: string;
  name: string;
}

function wantedName(reference: string): string {
  return nameKey(reference.replace(/^@/, ''));
}

export async function sparkByName(
  db: Queryable,
  workspaceId: string,
  reference: string,
): Promise<NamedSpark> {
  const { rows } = await db.query<NamedSpark>(
    'SELECT id, name FROM teammates WHERE workspace_id = $1 ORDER BY name',
    [workspaceId],
  );
  const wanted = wantedName(reference);
  const matches = rows.filter((row) => nameKey(row.name) === wanted);
  if (matches.length === 1) return matches[0]!;
  if (matches.length === 0) {
    const names = rows.map((row) => row.name).join(', ') || 'none';
    throw new SparkToolError(`No Spark called ${reference}. Sparks: ${names}.`);
  }
  throw new SparkToolError(
    `More than one Spark is called ${reference}. Ask the user to rename one on the Sparks page, then ask again.`,
  );
}

async function assertOpenChat(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
): Promise<void> {
  const { rows } = await db.query<{ session_type: string | null; archived: boolean }>(
    `SELECT session_type, archived_at IS NOT NULL AS archived FROM conversations
     WHERE id = $1 AND workspace_id = $2`,
    [conversationId, workspaceId],
  );
  const row = rows[0];
  if (!row) throw new SparkToolError(HANDOFF_REFUSALS.chatGone);
  if (row.session_type === 'terminal') throw new SparkToolError(ASK_SPARK_REFUSALS.terminal);
  if (row.archived) throw new SparkToolError(ASK_SPARK_REFUSALS.archived);
}

export async function handToSpark(
  context: SparkToolContext,
  action: AskSparkAction,
): Promise<Performed> {
  const { deps, scope } = context;
  const { handoff, text } = action;
  if (!handoff || !text) throw new SparkToolError(HANDOFF_REFUSALS.incomplete);
  if (action.conversationId) {
    await assertOpenChat(deps.db, scope.workspaceId, action.conversationId);
  }
  const started = await startSparkJob(
    {
      db: deps.db,
      workspaceId: scope.workspaceId,
      store: workflowStore(),
      runTarget: (id) => resolveRunTarget({ db: deps.db, workspaceId: scope.workspaceId }, id),
      chatFolders: deps.chatFolders,
    },
    {
      sparkId: handoff.sparkId,
      conversationId: action.conversationId,
      projectId: action.projectId,
      messageId: handoff.messageId,
      message: text,
      source: 'assistant',
    },
  );
  const where =
    handoff.place.kind === 'chat'
      ? `“${handoff.place.name}”`
      : `a new chat in ${handoff.place.name}`;
  const chatId = started.conversationId;
  const link = chatId ? sparkChatLink(chatId, deps.linkScheme) : null;
  return {
    message: `Handed a read-only job to ${handoff.sparkName} in ${where}. ${HANDOFF_REPLY_STAYS}${link ? `, or at ${link}` : '.'}`,
    url: null,
    output: { workflowRunId: started.id, conversationId: chatId, ...(link ? { link } : {}) },
  };
}
