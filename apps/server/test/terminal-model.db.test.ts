import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listAllThreads } from '../src/persistence/all-threads.ts';
import { sendUserMessage } from '../src/persistence/conversations.ts';
import {
  nativeTerminalTarget,
  recordTerminalLaunch,
  terminalLaunchModel,
  terminalModel,
} from '../src/persistence/native-terminal-settings.ts';
import { projectAt } from './thread-plan-fixtures.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let scratch: string;
let shop: { id: string; root: string };

beforeEach(async () => {
  t = await createTestDb();
  await connectCliProvider(t, 'claude');
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'spark-terminal-model-')));
  shop = await projectAt(t, scratch, 'shop');
});

afterEach(async () => {
  await t.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

async function terminalIn(projectId: string): Promise<string> {
  const id = randomUUID();
  await t.db.query(
    `INSERT INTO conversations (id, workspace_id, title, session_type, terminal_provider)
     VALUES ($1, $2, 'Terminal', 'terminal', 'claude')`,
    [id, t.workspaceId],
  );
  await t.db.query(
    'INSERT INTO conversation_projects (conversation_id, project_id, position) VALUES ($1, $2, 0)',
    [id, projectId],
  );
  await t.db.query(
    `INSERT INTO native_terminal_sessions (id, conversation_id, provider, state, cwd, label)
     VALUES ($1, $2, 'claude', 'ready', '/work', 'Claude')`,
    [randomUUID(), id],
  );
  return id;
}

async function setDefaultModel(model: string | null): Promise<void> {
  await t.db.query(
    `UPDATE provider_connections SET model = $2 WHERE workspace_id = $1 AND provider = 'claude'`,
    [t.workspaceId, model],
  );
}

async function turn(conversationId: string): Promise<string> {
  const target = await nativeTerminalTarget(t.db, conversationId, 'claude');
  const sent = await sendUserMessage(
    t.db,
    conversationId,
    { id: randomUUID(), content: 'Go on.' },
    target,
  );
  await t.db.query('DELETE FROM jobs WHERE run_id = $1', [sent.run.id]);
  return sent.run.id;
}

async function shownModel(conversationId: string): Promise<string | null> {
  const rows = await listAllThreads(t.db, t.workspaceId, { statuses: [], camp: null });
  return rows.find((row) => row.id === conversationId)?.model ?? null;
}

describe('a Terminal session’s model', () => {
  it('starts on Spark’s default model, never the agent’s own default', async () => {
    const chat = await terminalIn(shop.id);
    await setDefaultModel('default');
    expect(await terminalModel(t.db, chat, 'claude')).toBeNull();
    await setDefaultModel('sonnet');
    expect(await terminalModel(t.db, chat, 'claude')).toBe('sonnet');
  });

  it('keeps a model picked for the chat over the default', async () => {
    const chat = await terminalIn(shop.id);
    await setDefaultModel('sonnet');
    await t.db.query(`UPDATE conversations SET overrides = $2::jsonb WHERE id = $1`, [
      chat,
      JSON.stringify({ claude: { model: 'opus' } }),
    ]);
    expect(await terminalModel(t.db, chat, 'claude')).toBe('opus');
  });

  it('leaves the model to the agent when the chat picked its Default, over the last model used', async () => {
    const chat = await terminalIn(shop.id);
    await setDefaultModel('sonnet');
    const runId = await turn(chat);
    await t.db.query(`UPDATE runs SET used_model = 'claude-fable-5-2' WHERE id = $1`, [runId]);
    await t.db.query(`UPDATE conversations SET overrides = $2::jsonb WHERE id = $1`, [
      chat,
      JSON.stringify({ claude: { model: 'default' } }),
    ]);
    expect(await terminalModel(t.db, chat, 'claude')).toBeNull();
    await t.db.query(`UPDATE conversations SET overrides = '{}'::jsonb WHERE id = $1`, [chat]);
    expect(await terminalModel(t.db, chat, 'claude')).toBe('claude-fable-5-2');
  });

  it('shows the model it launched with, then the one the CLI reported using', async () => {
    const chat = await terminalIn(shop.id);
    await setDefaultModel('sonnet');
    const runId = await turn(chat);
    expect(await shownModel(chat)).toBe('sonnet');

    await t.db.query(`UPDATE runs SET used_model = 'claude-fable-5-2' WHERE id = $1`, [runId]);

    expect(await shownModel(chat)).toBe('claude-fable-5-2');
    expect(await terminalModel(t.db, chat, 'claude')).toBe('claude-fable-5-2');
  });

  it('launches a turn on the model its run recorded, even if the default changed since', async () => {
    const chat = await terminalIn(shop.id);
    await setDefaultModel('sonnet');
    const runId = await turn(chat);
    await setDefaultModel('opus');

    expect(await terminalLaunchModel(t.db, chat, 'claude', runId)).toBe('sonnet');
    expect(await terminalLaunchModel(t.db, chat, 'claude', null)).toBe('opus');
  });
  it('shows what this launch runs: its model, Default, then what the CLI reports', async () => {
    const chat = await terminalIn(shop.id);
    const oldRun = await turn(chat);
    await t.db.query(
      `UPDATE runs SET used_model = 'claude-fable-5-2', status = 'succeeded',
         finished_at = now() - interval '1 minute' WHERE id = $1`,
      [oldRun],
    );
    const session = (
      await t.db.query<{ id: string; generation: number }>(
        'SELECT id, generation FROM native_terminal_sessions WHERE conversation_id = $1',
        [chat],
      )
    ).rows[0]!;

    await recordTerminalLaunch(t.db, session, 'hooks', null);
    expect(await shownModel(chat)).toBeNull();

    await recordTerminalLaunch(t.db, session, 'hooks', 'sonnet');
    expect(await shownModel(chat)).toBe('sonnet');

    const newRun = await turn(chat);
    await t.db.query(`UPDATE runs SET used_model = 'claude-sonnet-5-5' WHERE id = $1`, [newRun]);
    expect(await shownModel(chat)).toBe('claude-sonnet-5-5');
  });
  it('relaunches with no new turn on the last model the CLI reported when nothing was picked', async () => {
    const chat = await terminalIn(shop.id);
    await setDefaultModel('sonnet');
    const runId = await turn(chat);
    await t.db.query(`UPDATE runs SET used_model = 'claude-fable-5-2' WHERE id = $1`, [runId]);

    expect(await terminalLaunchModel(t.db, chat, 'claude', null)).toBe('claude-fable-5-2');
  });

  it('shows a session launched before the launch model was stored by its newest run with a model', async () => {
    const chat = await terminalIn(shop.id);
    await setDefaultModel('sonnet');
    const older = await turn(chat);
    await t.db.query(
      `UPDATE runs SET used_model = 'claude-fable-5-2', created_at = now() - interval '1 minute' WHERE id = $1`,
      [older],
    );
    await setDefaultModel('default');
    await turn(chat);

    expect(await shownModel(chat)).toBe('claude-fable-5-2');
  });
});
