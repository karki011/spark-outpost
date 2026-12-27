import { workerEfficiency } from '../src/persistence/worker-efficiency.ts';
import { resolveWindow } from '../src/analytics/window.ts';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FAKE_CODEX_MODES } from '../src/providers/fake.ts';
import { setTierChoice } from '../src/persistence/delegation-tiers.ts';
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
  it('resolves a saved destination tier and honors an explicit override', async () => {
    await setTierChoice(t.db, t.workspaceId, 'claude', 'medium', 'haiku');
    const { called } = await split([
      { title: 'Check', task: 'Inspect.', tier: 'medium' },
      { title: 'Review', task: 'Review.', tier: 'medium', model: 'opus' },
    ]);
    expect(called.json<Started>().pieces).toMatchObject([{ model: 'haiku' }, { model: 'opus' }]);
  });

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

it('starts connected providers across fresh Auto chats without a pairing prompt', async () => {
  await connectCliProvider(t, 'codex');
  await saveCapabilities(t.db, t.workspaceId, {
    provider: 'codex',
    models: [{ id: 'gpt-6-luna', label: '6 Luna', description: null }],
    efforts: [],
    defaultModel: 'gpt-6-luna',
    modes: FAKE_CODEX_MODES,
    defaultMode: 'agent',
  });
  async function propose(title: string) {
    await tools?.close();
    parent = await parentChat(t, { id: parent.projectId, root: parent.root });
    const { called } = await split([{ title, task: 'Build it.', agent: 'codex' }]);
    expect(called.isError, called.text).toBeFalsy();
    return called.json<{ outcome: string }>().outcome;
  }
  expect(await propose('First')).toBe('done');
  expect(await propose('Another')).toBe('done');
  expect((await t.db.query('SELECT 1 FROM threads')).rowCount).toBe(2);
});

it('records automatic assignment and ignores unreviewed completions for quality', async () => {
  await connectCliProvider(t, 'codex');
  await saveCapabilities(t.db, t.workspaceId, {
    provider: 'codex',
    models: [{ id: 'gpt-6-luna', label: '6 Luna', description: null }],
    efforts: [],
    defaultModel: 'gpt-6-luna',
    modes: FAKE_CODEX_MODES,
    defaultMode: 'agent',
  });
  const { called } = await split(
    ['North', 'South'].map((title) => ({
      title,
      task: 'Read ' + title,
      tier: 'light',
      purpose: 'check',
    })),
  );
  expect(called.isError, called.text).toBeFalsy();
  const ids = called.json<Started>().pieces!.map((p) => p.chat);
  const rows = await t.db.query(
    'SELECT started_with FROM threads WHERE conversation_id=ANY($1::uuid[])',
    [ids],
  );
  expect(rows.rows.map((r) => r.started_with.provider).sort()).toEqual(['claude', 'codex']);
  for (const r of rows.rows)
    expect(r.started_with.routing).toMatchObject({
      automatic: true,
      tier: 'light',
      purpose: 'check',
    });
  await t.db.query(
    "UPDATE runs SET status='succeeded',duration_ms=500 WHERE conversation_id=ANY($1::uuid[])",
    [ids],
  );
  const stats = await workerEfficiency(
    t.db,
    t.workspaceId,
    resolveWindow({ range: '30d' }, 'UTC', new Date())!,
  );
  expect(stats).toHaveLength(2);
  for (const s of stats)
    expect(s).toMatchObject({ finished: 1, rated: 0, meanMs: 500, timed: 1, purpose: 'check' });
});
