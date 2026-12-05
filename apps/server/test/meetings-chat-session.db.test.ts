import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/api/app.ts';
import { meetingChatSession } from '../src/meetings/chat-session.ts';
import { testAppOptions, localClient } from './app-support.ts';
import { connectCliProvider, createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;

beforeEach(async () => {
  t = await createTestDb();
  await connectCliProvider(t, 'claude');
});

afterEach(async () => {
  await t.cleanup();
});

async function reply(conversationId: string, runId: string): Promise<string> {
  const id = randomUUID();
  await t.db.query(
    `INSERT INTO messages (id, conversation_id, role, content, run_id)
     VALUES ($1, $2, 'assistant', 'Answer', $3)`,
    [id, conversationId, runId],
  );
  return id;
}

async function session(
  conversationId: string,
  lastMessageId: string | null,
  agentKey = 'chat:claude',
): Promise<string> {
  const id = randomUUID();
  await t.db.query(
    `INSERT INTO provider_sessions
       (id, conversation_id, provider, agent_key, session_id, cwd, settings_hash, last_message_id)
     VALUES ($1, $2, 'claude', $3, $4, '/work', 'h', $5)`,
    [id, conversationId, agentKey, randomUUID(), lastMessageId],
  );
  return id;
}

const NONE = { session: null, lastRunId: null };

describe('the agent session a meeting’s questions build on', () => {
  it('is nothing for a chat that does not exist or has no session yet', async () => {
    expect(await meetingChatSession(t.db, t.workspaceId, randomUUID())).toEqual(NONE);
    const chat = await startChat(t, 'Catch me up');
    expect(await meetingChatSession(t.db, t.workspaceId, chat.conversationId)).toEqual(NONE);
  });

  it('names the open session and the run it last finished', async () => {
    const chat = await startChat(t, 'Catch me up');
    const answered = await reply(chat.conversationId, chat.runId);
    const id = await session(chat.conversationId, answered);
    expect(await meetingChatSession(t.db, t.workspaceId, chat.conversationId)).toEqual({
      session: id,
      lastRunId: chat.runId,
    });
  });

  it('names no run while a turn is open on the session', async () => {
    const chat = await startChat(t, 'Catch me up');
    const id = await session(chat.conversationId, null);
    expect(await meetingChatSession(t.db, t.workspaceId, chat.conversationId)).toEqual({
      session: id,
      lastRunId: null,
    });
  });

  it('is nothing once the session was closed, and names the one that replaced it', async () => {
    const chat = await startChat(t, 'Catch me up');
    const answered = await reply(chat.conversationId, chat.runId);
    const first = await session(chat.conversationId, answered);
    await t.db.query(
      `UPDATE provider_sessions SET closed_at = now(), close_reason = 'fresh',
         created_at = now() - interval '1 minute' WHERE id = $1`,
      [first],
    );
    expect(await meetingChatSession(t.db, t.workspaceId, chat.conversationId)).toEqual(NONE);
    const second = await session(chat.conversationId, null);
    expect((await meetingChatSession(t.db, t.workspaceId, chat.conversationId)).session).toBe(
      second,
    );
  });

  it('ignores a session of another agent, a child run or another workspace', async () => {
    const chat = await startChat(t, 'Catch me up');
    const answered = await reply(chat.conversationId, chat.runId);
    await session(chat.conversationId, answered, 'chat:codex');
    await session(chat.conversationId, answered, 'key:notes');
    expect(await meetingChatSession(t.db, t.workspaceId, chat.conversationId)).toEqual(NONE);
    await session(chat.conversationId, answered);
    expect(await meetingChatSession(t.db, randomUUID(), chat.conversationId)).toEqual(NONE);
  });

  it('is served on the Mac and refuses a malformed id', async () => {
    const client = localClient(createApp(testAppOptions(t)));
    const chat = await startChat(t, 'Catch me up');
    const id = await session(chat.conversationId, null);
    const found = await client
      .get(`/api/meetings/chat-sessions/${chat.conversationId}`)
      .expect(200);
    expect(found.body).toEqual({ session: id, lastRunId: null });
    await client.get('/api/meetings/chat-sessions/not-an-id').expect(400);
  });
});
