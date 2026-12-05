import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ABOUT_ME_ACTIVITY } from '@spark-outpost/contracts';
import { ABOUT_ME_HEADING } from '../src/about-me/lines.ts';
import { listLines } from '../src/about-me/store.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { createTestDb, type TestDb } from './support.ts';
import { driveToEnd, openChat, repliesOf, sendMessage } from './turn-support.ts';
import { connectAgents, startTurnWorker } from './turn-worker.ts';

let t: TestDb;
let worker: Worker;

beforeEach(async () => {
  t = await createTestDb();
  await connectAgents(t);
  worker = startTurnWorker(t);
});

afterEach(async () => {
  await worker.stop();
  await t.cleanup();
});

async function say(chat: string, text: string): Promise<string> {
  const runId = await sendMessage(t, chat, text);
  const { run } = await driveToEnd(t, chat, runId);
  expect(run.status).toBe('succeeded');
  return runId;
}

async function systemAppend(runId: string): Promise<string> {
  const reply = (await repliesOf(t, runId))[0]!;
  const json = reply.slice(reply.indexOf('session=') + 'session='.length).split('\n')[0]!;
  const report = JSON.parse(json) as { meta: { systemPrompt?: { append?: string } } | null };
  return report.meta?.systemPrompt?.append ?? '';
}

async function aboutMeNotes(runId: string): Promise<unknown[]> {
  const { rows } = await t.db.query<{ payload: { content: unknown } }>(
    `SELECT payload FROM run_events
     WHERE run_id = $1 AND type = 'ACTIVITY_SNAPSHOT' AND payload->>'activityType' = $2
     ORDER BY seq`,
    [runId, ABOUT_ME_ACTIVITY],
  );
  return rows.map((row) => row.payload.content);
}

describe('About me in a chat', { timeout: 120_000 }, () => {
  it('keeps a stated preference after the reply and notes it in the chat', async () => {
    const chat = await openChat(t);
    const runId = await say(chat, 'I prefer answers in British English.');

    const lines = await listLines(t.db, t.workspaceId);
    expect(lines).toMatchObject([
      { text: 'I prefer answers in British English', source: 'chat', conversationId: chat },
    ]);
    expect(await aboutMeNotes(runId)).toEqual([
      { lineId: lines[0]!.id, text: 'I prefer answers in British English' },
    ]);
  });

  it('sends the kept lines to the next turn of every chat', async () => {
    const before = await say(await openChat(t), 'Report #session');
    await say(await openChat(t), 'I prefer answers in British English.');
    const after = await say(await openChat(t), 'Report #session');

    expect(await systemAppend(before)).not.toContain(ABOUT_ME_HEADING);
    expect(await systemAppend(after)).toContain(
      `${ABOUT_ME_HEADING}\n- I prefer answers in British English`,
    );
  });

  it('notes nothing for an ordinary message', async () => {
    const chat = await openChat(t);
    const runId = await say(chat, 'What does this project do?');

    expect(await listLines(t.db, t.workspaceId)).toEqual([]);
    expect(await aboutMeNotes(runId)).toEqual([]);
  });
});
