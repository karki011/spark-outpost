import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/api/app.ts';
import { createAssistant } from '../src/meetings/assistant/index.ts';
import { createMeetingService } from '../src/meetings/service.ts';
import { attachToMeeting } from '../src/meetings/store.ts';
import { localClient, testAppOptions } from './app-support.ts';
import { pairDevice, remoteClient, setSwitches, turnRemoteOn } from './remote-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const PATH = '/api/meeting-assistant';
let t: TestDb;
let assistant: ReturnType<typeof createAssistant>;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await assistant?.shutdown();
  await t.cleanup();
});

async function recording(stop: () => Promise<void> = async () => undefined) {
  assistant = createAssistant(t.db, t.workspaceId, {
    fake: true,
    secrets: { get: async () => null },
  });
  const meetings = createMeetingService({
    db: t.db,
    workspaceId: t.workspaceId,
    source: {
      state: () => ({ available: true, reason: null }),
      start: async () => undefined,
      stop,
    },
    publish: () => undefined,
    assistant,
  });
  const app = createApp({ ...testAppOptions(t), meetings });
  const { id } = await meetings.start({ title: 'Pricing' });
  return { app, id, meetings, local: localClient(app) };
}

it('gives a phone the names of meeting files but never an id it could open them with', async () => {
  const { app, id, local } = await recording();
  const attachment = randomUUID();
  await t.db.query(
    `INSERT INTO attachments (id, workspace_id, name, media_type, kind, size, data)
     VALUES ($1, $2, 'roles.txt', 'text/plain', 'text', 4, $3)`,
    [attachment, t.workspaceId, Buffer.from('Lead')],
  );
  await attachToMeeting(t.db, t.workspaceId, id, attachment);
  await turnRemoteOn(app);
  const device = await pairDevice(app);
  await setSwitches(app, { meetingAssistant: true });
  const seen = await remoteClient(app, device.cookie).get(PATH).expect(200);
  expect(seen.body.files).toEqual([{ id: '0', name: 'roles.txt' }]);
  expect(JSON.stringify(seen.body)).not.toContain(attachment);
  expect((await local.get(PATH).expect(200)).body.files).toMatchObject([{ id: attachment }]);
});

it('tells every window on the Mac that a screenshot was asked for', async () => {
  const { id, local } = await recording();
  const status = async () => (await local.get('/api/meetings/status').expect(200)).body;
  const act = (action: object) => local.send('post', PATH, { id, action }).expect(200);
  expect(await status()).not.toHaveProperty('screenRequested');
  const requestId = randomUUID();
  await act({ kind: 'requestScreen', requestId });
  expect(await status()).toMatchObject({ recordingId: id, screenRequested: true });
  await act({ kind: 'dismissScreen', requestId, added: false });
  expect(await status()).not.toHaveProperty('screenRequested');
});

it('says what became of each screenshot request, and an old review leaves a newer one waiting', async () => {
  const { id, local } = await recording();
  const act = (action: object) => local.send('post', PATH, { id, action }).expect(200);
  const seen = async () => (await local.get(PATH).expect(200)).body.screenRequest;
  expect(await seen()).toBeNull();
  const [first, second] = [randomUUID(), randomUUID()];
  await act({ kind: 'requestScreen', requestId: first });
  await act({ kind: 'requestScreen', requestId: second });
  await act({ kind: 'dismissScreen', requestId: first, added: false });
  expect(await seen()).toEqual({ requestId: second, state: 'waiting' });
  await act({ kind: 'dismissScreen', requestId: second, added: false });
  expect(await seen()).toEqual({ requestId: second, state: 'declined' });
  await act({ kind: 'dismissScreen', requestId: second, added: true });
  expect(await seen()).toEqual({ requestId: second, state: 'added' });
  await act({ kind: 'dismissScreen', requestId: second, added: false });
  expect(await seen()).toEqual({ requestId: second, state: 'added' });
});

it('stops answering before the recording has finished stopping', async () => {
  let refused: unknown;
  const { id, meetings } = await recording(async () => {
    refused = await assistant
      .act(id, { kind: 'ask', question: 'Late question', requestId: randomUUID() })
      .catch((error: unknown) => error);
  });
  await meetings.stop(id);
  expect(refused).toMatchObject({ message: 'This meeting is not recording.' });
});
