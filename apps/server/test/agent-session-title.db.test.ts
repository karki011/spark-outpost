import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { updateConversation } from '../src/persistence/conversation-actions.ts';
import { applyReportedTitle } from '../src/persistence/auto-title.ts';
import { getConversationDetail, getSummary } from '../src/persistence/conversations.ts';
import { getRun } from '../src/persistence/runs.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';
import { driveToEnd, openChat, sendMessage } from './turn-support.ts';
import { connectAgents, fakeAgents, startTurnWorker } from './turn-worker.ts';

let t: TestDb;
let base: string;
let worker: Worker;
let chats = 0;

beforeAll(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'spark-agent-title-')));
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

beforeEach(async () => {
  t = await createTestDb();
  await connectAgents(t);
  chats += 1;
  worker = startTurnWorker(t, {
    providers: fakeAgents({ sessions: path.join(base, `sessions-${chats}`) }),
  });
});

afterEach(async () => {
  await worker.stop();
  await t.cleanup();
});

async function turn(conversationId: string, message: string): Promise<string> {
  const runId = await sendMessage(t, conversationId, message);
  const { run } = await driveToEnd(t, conversationId, runId);
  expect(run.status).toBe('succeeded');
  return runId;
}

const asking = (titles: unknown[]) =>
  `Look at the date divider #agenttitle ${JSON.stringify(titles)}`;

describe('the title an agent session reports', () => {
  it('names an automatically titled chat and survives a re-read', async () => {
    const conversationId = await openChat(t);
    await turn(conversationId, asking(['Fix the date divider']));

    expect(await getSummary(t.db, conversationId)).toMatchObject({
      title: 'Fix the date divider',
      titleSource: 'auto',
    });
    const detail = await getConversationDetail(t.db, conversationId);
    expect(detail?.conversation.title).toBe('Fix the date divider');
  });

  it('takes the last title the session reported in the turn', async () => {
    const conversationId = await openChat(t);
    await turn(conversationId, asking(['First guess', '', 'Fix the date divider']));
    expect((await getSummary(t.db, conversationId))?.title).toBe('Fix the date divider');
  });

  it('never replaces a name the user chose, before or during the turn', async () => {
    const conversationId = await openChat(t);
    await updateConversation(t.db, t.workspaceId, conversationId, { title: 'My name' });
    await turn(conversationId, asking(['Agent name']));
    expect(await getSummary(t.db, conversationId)).toMatchObject({
      title: 'My name',
      titleSource: 'user',
    });
  });

  it('keeps a name the user chose after an agent title named the chat', async () => {
    const conversationId = await openChat(t);
    await turn(conversationId, asking(['Agent name']));
    await updateConversation(t.db, t.workspaceId, conversationId, { title: 'My name' });
    await turn(conversationId, asking(['Another agent name']));
    expect(await getSummary(t.db, conversationId)).toMatchObject({
      title: 'My name',
      titleSource: 'user',
    });
  });

  it('ignores a title reported by a sub-agent session', async () => {
    const conversationId = await openChat(t);
    await turn(conversationId, 'Look at the routes #childtitle "Child session name"');
    expect((await getSummary(t.db, conversationId))?.title).not.toBe('Child session name');
  });

  it('flattens whitespace and control characters, and caps the length', async () => {
    const conversationId = await openChat(t);
    await turn(conversationId, asking(['  Fix\n the\u0007 date\t\tdivider ‮ ']));
    expect((await getSummary(t.db, conversationId))?.title).toBe('Fix the date divider');

    const long = `Rework ${'the date divider and its tests '.repeat(10)}`;
    const other = await openChat(t);
    await turn(other, asking([long]));
    const title = (await getSummary(t.db, other))!.title;
    expect(title.length).toBeLessThanOrEqual(100);
    expect(title).toMatch(/^Rework the date divider.*…$/);
  });

  it('ignores a title that is empty after cleaning', async () => {
    const conversationId = await openChat(t);
    await turn(conversationId, asking(['\n\u0007 \t']));
    expect(await getSummary(t.db, conversationId)).toMatchObject({ titleSource: 'message' });
  });

  it('shows on the chat while the turn is still running, and tells the page', async () => {
    const conversationId = await openChat(t);
    const listener = await t.db.connect();
    const changed: string[] = [];
    listener.on('notification', (message) => changed.push(message.payload ?? ''));
    await listener.query('LISTEN changes');
    try {
      const runId = await sendMessage(t, conversationId, `#linger ${asking(['Fix the divider'])}`);
      await eventually(async () =>
        (await getSummary(t.db, conversationId))?.title === 'Fix the divider' ? true : null,
      );
      expect((await getRun(t.db, runId))?.finishedAt ?? null).toBeNull();
      expect(await getSummary(t.db, conversationId)).toMatchObject({ titleSource: 'auto' });
      await eventually(async () =>
        changed.some(
          (payload) => payload.includes('"conversation"') && payload.includes(conversationId),
        )
          ? true
          : null,
      );
      const { run } = await driveToEnd(t, conversationId, runId);
      expect(run.status).toBe('succeeded');
      expect((await getSummary(t.db, conversationId))?.title).toBe('Fix the divider');
    } finally {
      listener.release();
    }
  });

  it('replaces an earlier automatic title in a later turn', async () => {
    const conversationId = await openChat(t);
    await turn(conversationId, asking(['First name']));
    await turn(conversationId, asking(['Second name']));
    expect(await getSummary(t.db, conversationId)).toMatchObject({
      title: 'Second name',
      titleSource: 'auto',
    });
  });
});

describe('writing a reported title during a turn', () => {
  async function queued(): Promise<{ conversationId: string; runId: string }> {
    await worker.stop();
    const conversationId = await openChat(t);
    const runId = await sendMessage(t, conversationId, 'Look at the date divider');
    return { conversationId, runId };
  }

  it('writes a new title once and skips the same title again', async () => {
    const { conversationId, runId } = await queued();
    expect(await applyReportedTitle(t.db, runId, 'Fix the divider')).toBe('show');
    expect(await applyReportedTitle(t.db, runId, 'Fix the divider')).toBe('keep');
    expect(await getSummary(t.db, conversationId)).toMatchObject({
      title: 'Fix the divider',
      titleSource: 'auto',
    });
  });

  it('leaves a title the user chose', async () => {
    const { conversationId, runId } = await queued();
    await updateConversation(t.db, t.workspaceId, conversationId, { title: 'My name' });
    expect(await applyReportedTitle(t.db, runId, 'Agent name')).toBe('keep');
    expect((await getSummary(t.db, conversationId))?.title).toBe('My name');
  });

  it('leaves a chat with a linked ticket', async () => {
    const { conversationId, runId } = await queued();
    await t.db.query(
      `INSERT INTO tickets (workspace_id, source, key, title, status, status_name, url, updated_at)
       VALUES ($1, 'jira', 'WEB-418', 'Export', 'in_progress', 'In Progress',
         'https://jira.example.test/WEB-418', now())`,
      [t.workspaceId],
    );
    await t.db.query(
      `INSERT INTO conversation_tickets
         (workspace_id, conversation_id, source, ticket_key, state, linked_by)
       VALUES ($1, $2, 'jira', 'WEB-418', 'linked', 'user')`,
      [t.workspaceId, conversationId],
    );
    const before = (await getSummary(t.db, conversationId))?.title;
    expect(await applyReportedTitle(t.db, runId, 'Agent name')).toBe('keep');
    expect((await getSummary(t.db, conversationId))?.title).toBe(before);
  });

  it("treats a name Spark gave one of the chat's sessions as an echo", async () => {
    const { conversationId, runId } = await queued();
    await t.db.query(
      `INSERT INTO provider_sessions
         (id, conversation_id, provider, agent_key, session_id, cwd, settings_hash, agent_title)
       VALUES (gen_random_uuid(), $1, 'claude', 'chat:claude', 's-1', '/tmp', 'hash', $2)`,
      [conversationId, 'Spark  Outpost chat'],
    );
    const before = (await getSummary(t.db, conversationId))?.title;
    expect(await applyReportedTitle(t.db, runId, 'Spark Outpost chat')).toBe('echo');
    expect((await getSummary(t.db, conversationId))?.title).toBe(before);
  });
});
