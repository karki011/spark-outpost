import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { homeHandoffResultSchema } from '@spark-outpost/contracts';
import { ensureAssistantChat } from '../src/companion/assistant.ts';
import { createTestApp, localClient } from './app-support.ts';
import { newSpark, useWorkflowsDir } from './crew-workflow-support.ts';
import { createTestDb, type TestDb } from './support.ts';
import { connectAgents } from './turn-worker.ts';

const REQUEST = 'Review the retry change in #612';

let t: TestDb;
let assistant: string;
let dropWorkflows: () => Promise<void>;

beforeEach(async () => {
  t = await createTestDb();
  dropWorkflows = await useWorkflowsDir();
  await connectAgents(t);
  await t.db.query(
    `INSERT INTO profiles (workspace_id, display_name, default_provider, onboarding_completed_at)
     VALUES ($1, 'Test User', 'claude', now())`,
    [t.workspaceId],
  );
  assistant = await ensureAssistantChat(t.db, t.workspaceId);
  await newSpark(t, 'Juniper');
});

afterEach(async () => {
  await t.cleanup();
  await dropWorkflows();
});

function api() {
  return localClient(createTestApp(t, { fixedRunProvider: null }));
}

function hand(spark: string, messageId = randomUUID()) {
  return api().send('post', '/api/spark-assistant/handoff', {
    spark,
    request: REQUEST,
    projectId: null,
    messageId,
  });
}

async function count(sql: string, values: unknown[]): Promise<number> {
  const { rows } = await t.db.query<{ n: string }>(sql, values);
  return Number(rows[0]!.n);
}

describe('a handoff confirmed on Home', () => {
  it('starts one read-only job as the assistant, in a new chat', async () => {
    const response = await hand('@juniper');

    expect(response.status).toBe(200);
    const result = homeHandoffResultSchema.parse(response.body);
    expect(result.sparkName).toBe('Juniper');
    expect(result.conversationId).not.toBe(assistant);
    const { rows } = await t.db.query<{ source: string; edits: boolean; kind: string }>(
      'SELECT source, edits, kind FROM workflow_runs WHERE id = $1',
      [result.workflowRunId],
    );
    expect(rows[0]).toEqual({ source: 'assistant', edits: false, kind: 'run' });
  });

  it('never records the handoff as the user’s message', async () => {
    const result = homeHandoffResultSchema.parse((await hand('Juniper')).body);

    const runs = await t.db.query<{ source: string | null }>(
      'SELECT source FROM runs WHERE conversation_id = $1',
      [result.conversationId],
    );
    expect(runs.rows.map((row) => row.source)).toEqual(['workflow']);
    const typed = await t.db.query<{ content: string }>(
      `SELECT content FROM messages WHERE conversation_id = $1 AND role = 'user'`,
      [result.conversationId],
    );
    expect(typed.rows.map((row) => row.content)).toEqual([`@spark-job ${REQUEST}`]);
    expect(
      await count('SELECT count(*) AS n FROM messages WHERE conversation_id = $1', [assistant]),
    ).toBe(0);
  });

  it('writes an audit entry that names Ask Spark and not the request', async () => {
    const result = homeHandoffResultSchema.parse((await hand('Juniper')).body);

    const { rows } = await t.db.query<{ method: string; payload: unknown }>(
      `SELECT l.method, l.payload FROM run_protocol_log l
       JOIN workflow_runs w ON w.run_id = l.run_id
       WHERE w.id = $1 AND l.method = 'spark/ask_spark'`,
      [result.workflowRunId],
    );
    expect(rows).toHaveLength(1);
    const text = JSON.stringify(rows[0]!.payload);
    expect(text).toContain('"by":"Ask Spark"');
    expect(text).toContain('Juniper');
    expect(text).not.toContain(REQUEST);
  });

  it('refuses a Spark that does not exist and starts nothing', async () => {
    const response = await hand('Nobody');

    expect(response.status).toBe(404);
    expect(response.body.error).toBe('No Spark called Nobody. Sparks: Juniper.');
    expect(await count('SELECT count(*) AS n FROM workflow_runs', [])).toBe(0);
  });

  it('starts one job when the same confirm arrives twice', async () => {
    const messageId = randomUUID();
    const first = homeHandoffResultSchema.parse((await hand('Juniper', messageId)).body);
    const second = homeHandoffResultSchema.parse((await hand('Juniper', messageId)).body);

    expect(second.workflowRunId).toBe(first.workflowRunId);
    expect(await count('SELECT count(*) AS n FROM workflow_runs', [])).toBe(1);
  });
});
