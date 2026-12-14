import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  acceptMemorySuggestionResponseSchema,
  memorySuggestionsStateSchema,
  type MemorySuggestionsState,
} from '@spark-outpost/contracts';
import { saveSuggestions } from '../src/persistence/chat-suggestions.ts';
import { setCampLeader } from '../src/persistence/camp-leader.ts';
import { suggestionsState } from '../src/suggestions/service.ts';
import type { RunInput } from '../src/workflow/run-input.ts';
import { sparkSession } from '../src/workflow/turn-facts.ts';
import { createTestApp, localClient } from './app-support.ts';
import {
  SEVERITY,
  SHORT,
  answerLabel,
  rowCount,
  seedCamp,
  seedChat,
  seedTurn,
  seedTypedChat,
  seedWorld,
  type World,
} from './memory-preview-support.ts';
import { dayAt, review, suggestionsOn, waiting } from './memory-suggestions-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let w: World;

beforeEach(async () => {
  t = await createTestDb();
  w = await seedWorld(t.db, t.workspaceId);
});

afterEach(async () => {
  await t.cleanup();
});

const api = () => localClient(createTestApp(t));
const recent = (hours: number) => new Date(Date.now() - hours * 3_600_000);
const parsed = (body: unknown): MemorySuggestionsState => memorySuggestionsStateSchema.parse(body);

describe('the routes', () => {
  it('turn the switch on only with Learn from past chats, and review when asked', async () => {
    const client = api();
    expect(parsed((await client.get('/api/memory/suggestions').expect(200)).body)).toMatchObject({
      historyEnabled: false,
      enabled: false,
    });
    const refused = await client
      .send('put', '/api/memory/suggestions/setting', { enabled: true })
      .expect(409);
    expect(refused.body).toEqual({ error: 'Turn on Learn from past chats first.' });
    await client.send('post', '/api/memory/suggestions/review').expect(409);

    await client.send('put', '/api/memory/history/setting', { enabled: true }).expect(200);
    const on = await client
      .send('put', '/api/memory/suggestions/setting', { enabled: true })
      .expect(200);
    expect(parsed(on.body)).toMatchObject({ enabled: true, suggestions: [] });
    await seedTypedChat(t.db, { workspaceId: t.workspaceId }, SHORT, new Date());

    const started = await client.send('post', '/api/memory/suggestions/review').expect(200);
    expect(parsed(started.body).reviewing).toBe(true);
    await answerLabel(t.db, t.workspaceId);

    const done = parsed((await client.get('/api/memory/suggestions').expect(200)).body);
    expect(done.reviewing).toBe(false);
    expect(done.chatsReadToday).toBe(1);
    expect(done.suggestions.map((s) => s.text)).toEqual([SHORT.slice(0, -1)]);
  });

  it('accept, edit, dismiss and offer dismissed again', async () => {
    const client = api();
    await suggestionsOn(t.db, t.workspaceId, recent(2));
    await seedTypedChat(t.db, { workspaceId: t.workspaceId }, SHORT, recent(1));
    await seedTypedChat(
      t.db,
      { workspaceId: t.workspaceId, sparkId: w.juniper.id },
      SEVERITY,
      recent(1),
    );
    await review(t.db, t.workspaceId, new Date());
    const [first, second] = await waiting(t.db, t.workspaceId, new Date());

    await client.send('post', `/api/memory/suggestions/${first!.id}/accept`, {}).expect(400);
    const accepted = await client
      .send('post', `/api/memory/suggestions/${first!.id}/accept`, {
        operationId: randomUUID(),
        text: 'Lead with the result',
      })
      .expect(200);
    const { result, state } = acceptMemorySuggestionResponseSchema.parse(accepted.body);
    expect(result.outcome).toBe('added');
    const saved = await t.db.query<{ body: string }>(
      'SELECT text AS body FROM about_me_lines UNION ALL SELECT body FROM teammate_memory_lines',
    );
    expect(saved.rows).toEqual([{ body: 'Lead with the result' }]);
    expect(state.suggestions.map((s) => s.id)).toEqual([second!.id]);
    await client
      .send('post', `/api/memory/suggestions/${first!.id}/accept`, { operationId: randomUUID() })
      .expect(404);
    await client.send('post', `/api/memory/commands/${result.operationId}/undo`).expect(200);

    const dismissed = await client
      .send('post', `/api/memory/suggestions/${second!.id}/dismiss`)
      .expect(200);
    expect(parsed(dismissed.body)).toMatchObject({ suggestions: [], dismissed: 1 });
    await client.send('post', `/api/memory/suggestions/${second!.id}/dismiss`).expect(404);
    const reset = await client.send('delete', '/api/memory/suggestions/dismissed').expect(200);
    expect(parsed(reset.body).dismissed).toBe(0);

    await client.send('put', '/api/memory/suggestions/setting', { enabled: false }).expect(200);
    await client
      .send('post', `/api/memory/suggestions/${second!.id}/accept`, { operationId: randomUUID() })
      .expect(409);
    expect(await rowCount(t.db, 'about_me_lines')).toBe(0);
  });
});

describe('one place for an About me line', () => {
  it('hides and drops the Insights About me kind while memory suggestions are on', async () => {
    await saveSuggestions(t.db, t.workspaceId, [
      {
        kind: 'about_me',
        title: 'Short',
        why: 'You said so.',
        text: 'I like it short.',
        habitIds: [],
      },
      { kind: 'draft_skill', title: 'Lint', why: 'You repeat it.', text: '1. Lint.', habitIds: [] },
    ]);
    const kinds = async () =>
      (await suggestionsState(t.db, t.workspaceId, new Date())).suggestions.map((s) => s.kind);
    expect((await kinds()).sort()).toEqual(['about_me', 'draft_skill']);

    await suggestionsOn(t.db, t.workspaceId);

    expect(await kinds()).toEqual(['draft_skill']);
  });
});

describe('which Spark did the turn', () => {
  it('is recorded when the camp’s leader answers, so the line goes to that Spark', async () => {
    await suggestionsOn(t.db, t.workspaceId);
    const camp = await seedChat(t.db, { workspaceId: t.workspaceId });
    const projectId = await seedCamp(w, 'web');
    await t.db.query('UPDATE projects SET camp_conversation_id = $2 WHERE id = $1', [
      projectId,
      camp,
    ]);
    await setCampLeader(t.db, t.workspaceId, projectId, w.juniper.id);
    const messageId = await seedTurn(t.db, camp, { text: SEVERITY, at: dayAt(0.1) });
    const { rows } = await t.db.query<{ id: string }>(
      'SELECT id FROM runs WHERE user_message_id = $1',
      [messageId],
    );

    await sparkSession(t.db, {
      assistant: false,
      parentRunId: null,
      role: null,
      workspaceId: t.workspaceId,
      provider: 'claude',
      projectRoots: [],
      identity: { threadId: camp, runId: rows[0]!.id },
    } as unknown as RunInput);
    await setCampLeader(t.db, t.workspaceId, projectId, w.atlas.id);
    await review(t.db, t.workspaceId, dayAt(1));

    expect((await waiting(t.db, t.workspaceId, dayAt(1))).map((s) => s.target)).toEqual([
      { kind: 'spark', sparkId: w.juniper.id, name: 'Juniper' },
    ]);
  });
});
