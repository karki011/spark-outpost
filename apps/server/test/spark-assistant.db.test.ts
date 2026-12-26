import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { modeForLegacy, sparkAssistantSchema } from '@spark-outpost/contracts';
import { ASSISTANT_PREAMBLE } from '../src/companion/assistant.ts';
import { resolveChatSettings } from '../src/persistence/chat-settings.ts';
import type { Provider, ProviderTurn } from '../src/providers/provider.ts';
import { EVERYTHING_AVAILABLE } from '../src/spark-mcp/availability.ts';
import { sparkToolsFor } from '../src/spark-mcp/server.ts';
import { startWorker, type Worker } from '../src/workflow/worker.ts';
import { createApp } from '../src/api/app.ts';
import { createTestApp, localClient, testAppOptions } from './app-support.ts';
import { connectCliProvider, createTestDb, eventually, type TestDb } from './support.ts';

let t: TestDb;
let worker: Worker | null = null;
let turns: ProviderTurn[];

beforeEach(async () => {
  t = await createTestDb();
  turns = [];
  await connectCliProvider(t, 'claude');
  await connectCliProvider(t, 'codex');
  await t.db.query(
    `INSERT INTO profiles (workspace_id, display_name, default_provider, onboarding_completed_at)
     VALUES ($1, 'Test User', 'codex', now())`,
    [t.workspaceId],
  );
});

afterEach(async () => {
  await worker?.stop();
  worker = null;
  await t.cleanup();
});

function recordingProvider(name: string): Provider {
  return {
    name,
    async *run(turn: ProviderTurn) {
      turns.push(turn);
      yield { kind: 'text_delta', delta: 'Nothing needs you right now.' };
    },
  };
}

function api() {
  return localClient(createTestApp(t, { fixedRunProvider: null }));
}

async function assistantId(): Promise<string> {
  const response = await api().send('post', '/api/spark-assistant');
  expect(response.status).toBe(200);
  return sparkAssistantSchema.parse(response.body).conversationId;
}

describe('Ask Spark', () => {
  it('keeps one read-only chat per user on the default provider, with no projects', async () => {
    const id = await assistantId();
    expect(await assistantId()).toBe(id);

    const settings = await resolveChatSettings(t.db, id);
    expect(settings.provider).toBe('codex');
    expect(settings.agentMode).toBe(modeForLegacy('codex', null, null));
    expect(settings.permission).toBe('ask');
    const { rows } = await t.db.query<{ title: string; projects: number }>(
      `SELECT title, (SELECT count(*) FROM conversation_projects WHERE conversation_id = $1)::int
         AS projects FROM conversations WHERE id = $1`,
      [id],
    );
    expect(rows[0]).toEqual({ title: 'Ask Spark', projects: 0 });

    await t.db.query(`UPDATE profiles SET default_provider = 'claude' WHERE workspace_id = $1`, [
      t.workspaceId,
    ]);
    expect(await assistantId()).toBe(id);
    expect((await resolveChatSettings(t.db, id)).provider).toBe('claude');
  });

  it('starts a local Pilot through the API in a fresh provider session with only Mac and restricted browser tools', async () => {
    const id = await assistantId();
    await t.db.query('UPDATE profiles SET mac_control=true WHERE workspace_id=$1', [t.workspaceId]);
    const app = createApp({ ...testAppOptions(t, { fixedRunProvider: null }), pilotMac: true });
    const endpoint = '/api/spark-assistant/pilot';
    const request = { id: randomUUID(), content: 'Open Calculator and read its display' };
    expect((await api().send('post', endpoint, request)).status).toBe(409);
    const sent = await localClient(app).send('post', endpoint, request);
    expect(sent.status).toBe(200);
    expect(sent.body.conversationId).toBe(id);
    worker = startWorker({
      db: t.db,
      runStore: pgRunStore(t.db),
      providers: new Map([['codex', recordingProvider('codex')]]),
      leaseSeconds: 30,
      pollMs: 20,
      cancelPollMs: 20,
    });
    const turn = await eventually(async () => turns[0]);
    expect(turn.sparkScope).toMatchObject({
      runId: sent.body.runId,
      conversationId: id,
      readOnly: true,
      assistant: true,
      pilot: true,
    });
    expect(turn.history).toEqual([]);
    expect(turn.preamble).toContain('Pilot mode');
    expect(turn.userMcp).toBeUndefined();
    expect(turn.session).toBeUndefined();
    expect(turn.steering).toBeUndefined();
    expect(turn.mode).toBe('chat');
    expect(sparkToolsFor(turn.sparkScope!, EVERYTHING_AVAILABLE).map((tool) => tool.name)).toEqual([
      'spark_browser_open',
      'spark_browser_act',
      'spark_browser_read',
      'spark_mac_apps',
      'spark_mac_read',
      'spark_mac_act',
    ]);
  });

  it('runs the turn with the Spark tools a chat gets and its own actions, no repo and no user MCP servers', async () => {
    const id = await assistantId();
    worker = startWorker({
      db: t.db,
      runStore: pgRunStore(t.db),
      providers: new Map([['codex', recordingProvider('codex')]]),
      leaseSeconds: 30,
      pollMs: 20,
      cancelPollMs: 20,
    });

    const sent = await api().send('post', `/api/conversations/${id}/messages`, {
      id: randomUUID(),
      content: 'Does anyone need anything?',
    });
    expect(sent.status).toBe(201);
    expect(sent.body.run.provider).toBe('codex');

    const turn = await eventually(async () => turns[0]);
    expect(turn.sparkScope).toMatchObject({ conversationId: id, readOnly: true, assistant: true });
    expect(turn.projectRoots ?? []).toEqual([]);
    expect(turn.repo).toBeUndefined();
    expect(turn.userMcp).toBeUndefined();
    expect(turn.preamble).toBe(ASSISTANT_PREAMBLE);

    const tools = sparkToolsFor(turn.sparkScope!, EVERYTHING_AVAILABLE);
    expect(tools.length).toBeGreaterThan(0);
    expect(tools.filter((tool) => tool.acts).map((tool) => tool.name)).toEqual([
      'spark_db_write',
      'spark_create_ticket',
      'spark_comment_ticket',
      'spark_transition_ticket',
      'spark_assign_ticket',
      'spark_create_spark',
      'spark_update_spark',
      'spark_workflow',
      'spark_add_mcp_server',
      'spark_update_mcp_server',
      'spark_switch_mcp_server',
      'spark_remove_mcp_server',
      'spark_prepare_setup',
      'spark_browser_act',
      'spark_browser_devtools',
      'spark_mac_act',
      'spark_calendar_edit',
      'spark_jira_edit',
      'spark_confluence_edit',
      'spark_servicenow_edit',
      'spark_crew_edit',
      'spark_link_repo',
      'spark_clone_repo',
      'spark_start_chat',
      'spark_send_to_chat',
      'spark_stop_chat',
      'spark_archive_chat',
      'spark_answer_card',
      'spark_pause',
      'spark_start_ticket',
      'spark_hand_to_spark',
      'spark_clear_finished',
      'spark_set_aside',
      'spark_meeting',
    ]);
    expect(sparkToolsFor({}, EVERYTHING_AVAILABLE).some((tool) => tool.acts)).toBe(true);
  });

  it('refuses before setup is finished', async () => {
    await t.db.query('DELETE FROM profiles WHERE workspace_id = $1', [t.workspaceId]);
    const response = await api().send('post', '/api/spark-assistant');
    expect(response.status).toBe(409);
  });
});
