import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveCapabilities } from '../src/persistence/chat-settings.ts';
import {
  recordedHooks,
  startSparkTools,
  type RecordedHooks,
  type SparkToolsHarness,
} from './spark-mcp-support.ts';
import {
  parentChat,
  projectAt,
  userTurn,
  withDoneChecks,
  type ParentChat,
} from './thread-plan-fixtures.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let scratch: string;
let recorded: RecordedHooks;
let tools: SparkToolsHarness | null = null;
let parent: ParentChat;

beforeEach(async () => {
  t = await createTestDb();
  recorded = recordedHooks();
  await connectCliProvider(t, 'claude');
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'spark-threads-')));
  parent = await parentChat(t, await projectAt(t, scratch, 'shop'));
  await saveCapabilities(t.db, t.workspaceId, {
    provider: 'claude',
    models: [
      { id: 'opus', label: 'Opus 5.5', description: null },
      { id: 'haiku', label: 'Haiku 5.5', description: null },
    ],
    efforts: [{ id: 'high', label: 'High', description: null }],
    defaultModel: 'opus',
  });
});

afterEach(async () => {
  recorded.stop();
  await tools?.close();
  tools = null;
  await t.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

interface Started {
  pieces?: { chat: string }[];
}

async function split(pieces: unknown[]) {
  const runId = await userTurn(t, parent.id, 'Fix checkout.', 'auto');
  tools = await startSparkTools(t, { conversationId: parent.id, runId, actions: recorded.hooks });
  const called = await tools.call('spark_threads', { pieces: withDoneChecks(pieces) });
  return { called };
}

describe('the model and effort spark_threads reports', () => {
  it('takes a full model id and names the model and effort it resolved to', async () => {
    const { called } = await split([
      { title: 'Notes', task: 'Write notes.', model: 'claude-haiku-5-5' },
    ]);
    expect(called.json<Started>().pieces?.[0]).toMatchObject({
      model: 'haiku',
      modelName: 'Haiku 5.5',
      effort: 'high',
    });
    const detail = await tools!.call('spark_chat', { chat: parent.id });
    expect(detail.json<{ threads: unknown[] }>().threads[0]).toMatchObject({
      model: 'haiku',
      modelName: 'Haiku 5.5',
      effort: 'high',
    });
  });

  it('names the effort the thread started with, not the chat’s current one', async () => {
    const { called } = await split([{ title: 'Notes', task: 'Write notes.', model: 'haiku' }]);
    const id = called.json<Started>().pieces?.[0]?.chat;
    await t.db.query(
      `UPDATE threads SET started_with = jsonb_set(started_with, '{effort}', 'null') WHERE conversation_id = $1`,
      [id],
    );
    await t.db.query(`UPDATE conversations SET overrides = $2::jsonb WHERE id = $1`, [
      id,
      JSON.stringify({ claude: { model: 'opus', effort: 'high' } }),
    ]);
    const detail = await tools!.call('spark_chat', { chat: parent.id });

    expect(detail.json<{ threads: unknown[] }>().threads[0]).toMatchObject({
      model: 'haiku',
      effort: null,
    });
  });
  it('keeps the effort a thread started with when it started on no model of its own', async () => {
    const { called } = await split([{ title: 'Notes', task: 'Write notes.', effort: 'high' }]);
    const id = called.json<Started>().pieces?.[0]?.chat;
    await t.db.query(
      `UPDATE threads SET started_with = jsonb_set(started_with, '{model}', 'null') WHERE conversation_id = $1`,
      [id],
    );
    await t.db.query(`UPDATE conversations SET overrides = $2::jsonb WHERE id = $1`, [
      id,
      JSON.stringify({ claude: { model: 'opus', effort: 'low' } }),
    ]);
    const detail = await tools!.call('spark_chat', { chat: parent.id });
    expect(detail.json<{ threads: unknown[] }>().threads[0]).toMatchObject({ effort: 'high' });
  });
});
