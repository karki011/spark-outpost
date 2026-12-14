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
let juniper: string;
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
  juniper = (await newSpark(t, 'Juniper')).id;
});

afterEach(async () => {
  await t.cleanup();
  await dropWorkflows();
});

function api() {
  return localClient(createTestApp(t, { fixedRunProvider: null }));
}

function hand(extra: Record<string, unknown> = {}) {
  return api().send('post', '/api/spark-assistant/handoff', {
    sparkId: juniper,
    spark: 'Juniper',
    request: REQUEST,
    projectId: null,
    messageId: randomUUID(),
    ...extra,
  });
}

async function auditPayloads(workflowRunId: string): Promise<string[]> {
  const { rows } = await t.db.query<{ payload: unknown }>(
    `SELECT l.payload FROM run_protocol_log l
     JOIN workflow_runs w ON w.run_id = l.run_id
     WHERE w.id = $1 AND l.method = 'spark/ask_spark'`,
    [workflowRunId],
  );
  return rows.map((row) => JSON.stringify(row.payload));
}

async function count(sql: string, values: unknown[]): Promise<number> {
  const { rows } = await t.db.query<{ n: string }>(sql, values);
  return Number(rows[0]!.n);
}

describe('a handoff confirmed on Home', () => {
  it('starts one read-only job as the assistant, in a new chat', async () => {
    const response = await hand();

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
    const result = homeHandoffResultSchema.parse((await hand()).body);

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
    const result = homeHandoffResultSchema.parse((await hand()).body);

    const payloads = await auditPayloads(result.workflowRunId);
    expect(payloads).toHaveLength(1);
    const text = payloads[0]!;
    expect(text).toContain('"spoken":false');
    expect(text).toContain('"by":"Ask Spark"');
    expect(text).toContain('Juniper');
    expect(text).not.toContain(REQUEST);
  });

  it('refuses a Spark that does not exist and starts nothing', async () => {
    const response = await hand({ sparkId: randomUUID(), spark: 'Nobody' });

    expect(response.status).toBe(409);
    expect(response.body.error).toContain('Nobody was renamed or removed');
    expect(await count('SELECT count(*) AS n FROM workflow_runs', [])).toBe(0);
  });

  it('starts one job when the same confirm arrives twice', async () => {
    const messageId = randomUUID();
    const first = homeHandoffResultSchema.parse((await hand({ messageId })).body);
    const second = homeHandoffResultSchema.parse((await hand({ messageId })).body);

    expect(second.workflowRunId).toBe(first.workflowRunId);
    expect(await count('SELECT count(*) AS n FROM workflow_runs', [])).toBe(1);
  });

  it('starts nothing when the chosen Spark was renamed and another took its name', async () => {
    await t.db.query('UPDATE teammates SET name = $1 WHERE id = $2', ['Old Juniper', juniper]);
    await newSpark(t, 'Juniper');

    const response = await hand();

    expect(response.status).toBe(409);
    expect(response.body.error).toContain('Send the message again to confirm');
    expect(await count('SELECT count(*) AS n FROM workflow_runs', [])).toBe(0);
  });

  it('refuses a Spark of another workspace', async () => {
    const elsewhere = randomUUID();
    await t.db.query(
      `INSERT INTO workspaces (id, name, slug) VALUES ($1, 'Elsewhere', 'elsewhere')`,
      [elsewhere],
    );
    await t.db.query('UPDATE teammates SET workspace_id = $1 WHERE id = $2', [elsewhere, juniper]);

    const response = await hand();

    expect(response.status).toBe(409);
    expect(await count('SELECT count(*) AS n FROM workflow_runs', [])).toBe(0);
  });

  it('records that a dictated handoff was spoken', async () => {
    const result = homeHandoffResultSchema.parse((await hand({ spoken: true })).body);

    expect((await auditPayloads(result.workflowRunId))[0]).toContain('"spoken":true');
  });
});
