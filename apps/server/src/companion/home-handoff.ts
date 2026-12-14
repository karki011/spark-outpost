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
import { ASK_SPARK_ACTOR } from '../spark-mcp/actions/confirm.ts';

const AUDIT_METHOD = 'spark/ask_spark';

export class HomeHandoffError extends Error {
  readonly status: 404 | 409;

  constructor(message: string, status: 404 | 409 = 404) {
    super(message);
    this.status = status;
  }
}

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

async function confirmedSpark(deps: HomeHandoffDeps, input: HomeHandoffRequest) {
  const { rows } = await deps.db.query<{ id: string; name: string }>(
    'SELECT id, name FROM teammates WHERE id = $1 AND workspace_id = $2',
    [input.sparkId, deps.workspaceId],
  );
  const spark = rows[0];
  if (!spark || spark.name !== input.spark) {
    throw new HomeHandoffError(
      `${input.spark} was renamed or removed after you chose it. Nothing was handed off. Send the message again to confirm.`,
      409,
    );
  }
  return spark;
}

async function audit(
  db: Db,
  runId: string,
  action: AskSparkAction,
  spoken: boolean,
): Promise<void> {
  const payload = {
    action: askSparkAuditFacts(action),
    by: ASK_SPARK_ACTOR,
    from: 'home',
    spoken,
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
  const spark = await confirmedSpark(deps, input);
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
    await audit(
      deps.db,
      started.runId,
      {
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
      },
      input.spoken,
    );
  }
  return {
    sparkName: spark.name,
    conversationId: started.conversationId,
    workflowRunId: started.id,
  };
}
