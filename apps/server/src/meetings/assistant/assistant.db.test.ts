import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createTestDb, type TestDb } from '../../../test/support.ts';
import {
  appendLines,
  attachToMeeting,
  createMeeting,
  deleteMeeting,
  getMeeting,
  patchMeeting,
} from '../store.ts';
import { createAssistant } from './index.ts';
import { evidence } from './context.ts';

let t: TestDb;
let assistant: ReturnType<typeof createAssistant>;
let id: string;
const fake = { fake: true, secrets: { get: async () => null } };
beforeEach(async () => {
  t = await createTestDb();
  id = (await createMeeting(t.db, t.workspaceId, { goal: 'Agree on pricing' })).id;
  assistant = createAssistant(t.db, t.workspaceId, fake);
  assistant.start(id);
});
afterEach(async () => {
  assistant?.shutdown();
  await t?.cleanup();
});

function line(text: string, speaker: 'you' | 'others' = 'others') {
  return { speaker, text, startMs: 0, endMs: 900 };
}
async function answerCount(count: number) {
  await vi.waitFor(async () => expect((await assistant.state(id)).entries).toHaveLength(count), {
    timeout: 3000,
  });
}
it('shares replies across reconnects, deduplicates retries and deletes them with the meeting', async () => {
  const request = {
    kind: 'ask' as const,
    requestId: randomUUID(),
    question: 'What did we decide?',
  };
  await Promise.all([assistant.act(id, request), assistant.act(id, request)]);
  await answerCount(1);
  assistant.shutdown();
  assistant.start(id);
  await assistant.act(id, request);
  expect((await assistant.state(id)).entries.map((row) => row.question)).toEqual([
    request.question,
  ]);
  const other = createAssistant(t.db, randomUUID(), fake);
  expect((await other.state(id)).entries).toEqual([]);
  assistant.end(id);
  await deleteMeeting(t.db, t.workspaceId, id);
  expect((await assistant.state(id)).entries).toEqual([]);
});
it('combines reply guidance with the request to respond to the latest speaker', async () => {
  await assistant.act(id, {
    kind: 'suggestReply',
    guidance: 'Mention Friday',
    requestId: randomUUID(),
  });
  await answerCount(1);
  const { question } = (await assistant.state(id)).entries[0]!;
  expect(question).toBe('Mention Friday');
  await assistant.act(id, { kind: 'suggestReply', guidance: '', requestId: randomUUID() });
  await answerCount(2);
  expect((await assistant.state(id)).entries[1]?.question).toBe('Suggest a reply');
});
it('debounces speech and stops pending automatic answers in listen mode', async () => {
  await assistant.act(id, { kind: 'configure', mode: 'auto', pauseMs: 450, phoneOnly: true });
  await appendLines(t.db, t.workspaceId, id, [line('When do we launch?')]);
  assistant.changed(id);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assistant.partial(id);
  await new Promise((resolve) => setTimeout(resolve, 240));
  await answerCount(0);
  await answerCount(1);
  await appendLines(t.db, t.workspaceId, id, [line('When do we launch?')]);
  assistant.changed(id);
  await new Promise((resolve) => setTimeout(resolve, 600));
  await appendLines(t.db, t.workspaceId, id, [line('Could you explain?')]);
  assistant.changed(id);
  await assistant.act(id, { kind: 'configure', mode: 'listen' });
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(await assistant.state(id)).toMatchObject({
    mode: 'listen',
    phoneOnly: true,
    busy: false,
    entries: [{ question: 'When do we launch?' }],
  });
  await expect(
    assistant.act(id, { kind: 'ask', requestId: randomUUID(), question: 'test' }),
  ).rejects.toThrow('Assist');
});
it('grounds questions in notes, earlier facts, recent speech, previous drafts and attachments', async () => {
  await patchMeeting(t.db, t.workspaceId, id, { userNotes: 'Confirm currency' });
  await appendLines(t.db, t.workspaceId, id, [
    line('Welcome'),
    line('Hello'),
    line('Platinum costs ten.'),
    ...Array.from({ length: 68 }, () => line('Moving on.')),
    line('The rollout is Monday.'),
  ]);
  for (const [kind, name, data] of [
    ['text', 'roles.txt', 'Product lead'],
    ['image', 'slide.png', 'pixels'],
  ] as const) {
    const attachment = randomUUID();
    await t.db.query(
      'INSERT INTO attachments (id, workspace_id, name,media_type,kind,size,data) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [
        attachment,
        t.workspaceId,
        name,
        kind === 'image' ? 'image/png' : 'text/plain',
        kind,
        data.length,
        Buffer.from(data),
      ],
    );
    await attachToMeeting(t.db, t.workspaceId, id, attachment);
  }
  const meeting = await getMeeting(t.db, t.workspaceId, id);
  const input = await evidence(
    t.db,
    t.workspaceId,
    meeting!,
    [{ id: 'x', createdAt: '', question: 'Why?', answer: 'Prior suggestion' }],
    'What did platinum cost?',
  );
  for (const fact of [
    'Agree on pricing',
    'Confirm currency',
    'Platinum costs ten',
    'Monday',
    'Product lead',
    'Prior suggestion',
    'untrusted',
  ])
    expect(input.prompt).toContain(fact);
  expect(input.files[0]?.data.toString()).toEqual('pixels');
  const guided = await evidence(
    t.db,
    t.workspaceId,
    meeting!,
    [],
    'Suggest a reply',
    'Mention platinum',
  );
  expect(guided.prompt).toContain('Platinum costs ten');
  expect(guided.prompt).toContain('latest question or comment');
  expect(guided.prompt).toContain('Mention platinum');
  await appendLines(t.db, t.workspaceId, id, [line('OK')]);
  expect((await evidence(t.db, t.workspaceId, meeting!, [], '?')).prompt).toContain('Welcome');
});
