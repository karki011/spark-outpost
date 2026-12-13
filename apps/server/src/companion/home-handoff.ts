import {
  askSparkAuditFacts,
  ASK_SPARK_PLACE_MAX,
  type AskSparkAction,
  type HomeHandoffRequest,
  type HomeHandoffResult,
} from '@spark-outpost/contracts';
import { resolveRunTarget } from '../api/run-target.ts';
import { startSparkJob } from '../crew-flows/start-run.ts';
import { workflowStore } from '../crew-flows/workflow-store.ts';
import { insertFinishedRunEntries } from '../persistence/audit-log.ts';
import type { Db } from '../persistence/db.ts';
import { sparkByName } from '../spark-mcp/actions/ask-spark-handoff.ts';
import { ASK_SPARK_ACTOR } from '../spark-mcp/actions/confirm.ts';
import { SparkToolError } from '../spark-mcp/tool.ts';

const AUDIT_METHOD = 'spark/ask_spark';

export class HomeHandoffError extends Error {}

interface HomeHandoffDeps {
  db: Db;
  workspaceId: string;
  chatFolders?: string | undefined;
}

async function campName(deps: HomeHandoffDeps, projectId: string | null): Promise<string> {
  if (projectId === null) return '';
  const { rows } = await deps.db.query<{ name: string }>(
    'SELECT name FROM projects WHERE id = $1 AND workspace_id = $2',
    [projectId, deps.workspaceId],
  );
  const row = rows[0];
  if (!row) throw new HomeHandoffError('That camp no longer exists.');
  return row.name;
}

async function namedSpark(deps: HomeHandoffDeps, reference: string) {
  try {
    return await sparkByName(deps.db, deps.workspaceId, reference);
  } catch (error) {
    if (error instanceof SparkToolError) throw new HomeHandoffError(error.message);
    throw error;
  }
}

async function audit(db: Db, runId: string, action: AskSparkAction): Promise<void> {
  const payload = {
    action: askSparkAuditFacts(action),
    by: ASK_SPARK_ACTOR,
    from: 'home',
    outcome: 'performed',
  };
  const { rows } = await db.query(
    'SELECT 1 FROM run_protocol_log WHERE run_id = $1 AND method = $2 LIMIT 1',
    [runId, AUDIT_METHOD],
  );
  if (rows.length > 0) return;
  await insertFinishedRunEntries(db, runId, [
    {
      at: new Date(),
      direction: 'harness',
      kind: 'notification',
      method: AUDIT_METHOD,
      rpcId: null,
      sizeBytes: Buffer.byteLength(JSON.stringify(payload)),
      truncated: false,
      payload,
    },
  ]);
}

export async function handFromHome(
  deps: HomeHandoffDeps,
  input: HomeHandoffRequest,
): Promise<HomeHandoffResult> {
  const spark = await namedSpark(deps, input.spark);
  const place = await campName(deps, input.projectId);
  const started = await startSparkJob(
    {
      db: deps.db,
      workspaceId: deps.workspaceId,
      store: workflowStore(),
      runTarget: (id) => resolveRunTarget({ db: deps.db, workspaceId: deps.workspaceId }, id),
      chatFolders: deps.chatFolders,
    },
    {
      sparkId: spark.id,
      conversationId: null,
      projectId: input.projectId,
      messageId: input.messageId,
      message: input.request,
      source: 'assistant',
    },
  );
  if (started.runId) {
    await audit(deps.db, started.runId, {
      action: 'ask_spark',
      op: 'hand_to_spark',
      summary: `Hand a job to ${spark.name}`,
      conversationId: null,
      projectId: input.projectId,
      approvalId: null,
      answer: null,
      ticket: null,
      text: null,
      meeting: null,
      handoff: {
        sparkId: spark.id,
        sparkName: spark.name,
        messageId: input.messageId,
        place: { kind: 'camp', name: place.slice(0, ASK_SPARK_PLACE_MAX) },
      },
    });
  }
  return {
    sparkName: spark.name,
    conversationId: started.conversationId,
    workflowRunId: started.id,
  };
}
