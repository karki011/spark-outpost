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
  const act = (kind: string) => local.send('post', PATH, { id, action: { kind } }).expect(200);
  expect(await status()).not.toHaveProperty('screenRequested');
  await act('requestScreen');
  expect(await status()).toMatchObject({ recordingId: id, screenRequested: true });
  await act('dismissScreen');
  expect(await status()).not.toHaveProperty('screenRequested');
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
