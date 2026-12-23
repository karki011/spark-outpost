import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { createAssistant } from '../src/meetings/assistant/index.ts';
import { memorySecretStore } from '../src/setup/secrets.ts';
import { createApp } from '../src/api/app.ts';
import { createMeetingService } from '../src/meetings/service.ts';
import { createMeeting, endMeeting } from '../src/meetings/store.ts';
import { testAppOptions, localClient } from './app-support.ts';
import { createTestDb } from './support.ts';

it('returns only the latest 25 saved answers after recording ends', async ({ onTestFinished }) => {
  const t = await createTestDb();
  onTestFinished(() => t.cleanup());
  const assistant = createAssistant(t.db, t.workspaceId, {
    fake: true,
    secrets: memorySecretStore(),
  });
  const meetings = createMeetingService({
    db: t.db,
    workspaceId: t.workspaceId,
    assistant,
    source: null,
    publish: () => {},
  });
  const client = localClient(createApp({ ...testAppOptions(t), meetings }));
  const { id } = await createMeeting(t.db, t.workspaceId, { title: 'Pricing' });
  const path = `/api/meetings/${id}`;
  await client.get(path + '/answers').expect(409);
  await endMeeting(t.db, t.workspaceId, id);
  expect((await client.get(path + '/answers').expect(200)).body).toEqual([]);
  await t.db.query(
    `INSERT INTO meeting_assistant_answers (meeting_id, request_id, question, answer, created_at)
       SELECT $1, n::text, 'Question', 'Answer', now()+n * interval '1 sec'
       FROM generate_series(1,26) n`,
    [id],
  );
  const response = await client.get(path + '/answers').expect(200);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.body).toHaveLength(25);
  expect(response.body[0].id).toBe('2');
  expect(response.body[24].id).toBe('26');
  await client.get(`/api/meetings/${randomUUID()}/answers`).expect(404);
});
