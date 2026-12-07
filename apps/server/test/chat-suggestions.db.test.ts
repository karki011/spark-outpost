import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chatSuggestionsStateSchema } from '@spark-outpost/contracts';
import { loadReviewChats, saveReviews, waitingChatIds } from '../src/persistence/chat-reviews.ts';
import {
  finishSuggestionRun,
  saveSuggestions,
  suggestionStepByRun,
} from '../src/persistence/chat-suggestions.ts';
import type { ChatReviewResult } from '../src/suggestions/review-parse.ts';
import { advanceSuggestions, reviewWindow } from '../src/suggestions/service.ts';
import { createTestApp, LOCAL_HEADERS } from './app-support.ts';
import { seedAnalyticsTurn, seedProjectChat } from './analytics-seed.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let app: ReturnType<typeof createTestApp>;

beforeEach(async () => {
  t = await createTestDb();
  app = createTestApp(t);
  await connectCliProvider(t, 'claude');
  await t.db.query(
    `INSERT INTO profiles (workspace_id, display_name, default_provider, onboarding_completed_at)
     VALUES ($1, 'Test User', 'claude', now())`,
    [t.workspaceId],
  );
});

afterEach(async () => {
  await t.cleanup();
});

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);

async function state() {
  const response = await request(app).get('/api/analytics/suggestions').set(LOCAL_HEADERS);
  expect(response.status).toBe(200);
  return chatSuggestionsStateSchema.parse(response.body);
}

async function turnOn() {
  const response = await request(app)
    .put('/api/analytics/suggestions/setting')
    .set(LOCAL_HEADERS)
    .send({ enabled: true });
  expect(response.status).toBe(200);
}

async function chatWithTurn(hours: number): Promise<{ chat: string; messageId: string }> {
  const chat = await seedProjectChat(t.db, t.workspaceId, null);
  await seedAnalyticsTurn(t.db, { conversationId: chat, createdAt: hoursAgo(hours) });
  const { rows } = await t.db.query<{ id: string }>(
    'SELECT id FROM messages WHERE conversation_id = $1',
    [chat],
  );
  return { chat, messageId: rows[0]!.id };
}

async function runningStep() {
  const { rows } = await t.db.query<{ run_id: string }>(
    `SELECT run_id FROM chat_suggestion_runs WHERE status = 'running'`,
  );
  const runId = rows[0]?.run_id;
  if (!runId) return null;
  const step = await suggestionStepByRun(t.db, runId);
  return step ? { runId, input: step.input } : null;
}

async function finishLabelRun(reviews: (chatId: string, through: string) => ChatReviewResult) {
  const step = await runningStep();
  if (step?.input.step !== 'label') throw new Error('No label run is running');
  await saveReviews(
    t.db,
    t.workspaceId,
    step.input.sent.map((chat) => reviews(chat.chatId, chat.through)),
  );
  await finishSuggestionRun(t.db, step.runId, null);
  return step.input.sent;
}

describe('chat suggestions', () => {
  it('is off until turned on and starts nothing while off', async () => {
    await chatWithTurn(3);
    await advanceSuggestions(t.db, t.workspaceId, false);
    expect(await runningStep()).toBeNull();
    expect(await state()).toMatchObject({ enabled: false, running: false, waiting: 0 });
  });

  it('labels quiet chats, then suggests from habits seen in two chats', async () => {
    const first = await chatWithTurn(3);
    const second = await chatWithTurn(4);
    const recent = await chatWithTurn(0.5);
    await turnOn();
    await advanceSuggestions(t.db, t.workspaceId, false);
    const message = new Map([
      [first.chat, first.messageId],
      [second.chat, second.messageId],
    ]);
    const sent = await finishLabelRun((chatId, through) => ({
      chatId,
      through,
      state: 'labelled',
      outcome: 'completed',
      habits: [
        {
          messageId: message.get(chatId)!,
          kind: 'repeated_instruction',
          text: 'Run the linter before committing.',
        },
      ],
    }));
    expect(sent.map((chat) => chat.chatId).sort()).toEqual([first.chat, second.chat].sort());
    expect(sent.some((chat) => chat.chatId === recent.chat)).toBe(false);

    await advanceSuggestions(t.db, t.workspaceId, false);
    const step = await runningStep();
    if (step?.input.step !== 'suggest') throw new Error('No suggest run is running');
    expect(step.input.sent).toHaveLength(2);
    await saveSuggestions(t.db, t.workspaceId, [
      {
        kind: 'draft_skill',
        title: 'Lint before commit',
        why: 'You keep asking for the linter before a commit.',
        text: '1. Run the linter.',
        habitIds: step.input.sent.map((habit) => habit.habitId),
      },
    ]);
    await finishSuggestionRun(t.db, step.runId, null);

    const ready = await state();
    expect(ready).toMatchObject({ enabled: true, running: false, reviewed: 2, error: null });
    expect(ready.outcomes).toEqual([{ outcome: 'completed', chats: 2 }]);
    expect(ready.suggestions).toHaveLength(1);
    expect(ready.suggestions[0]).toMatchObject({ kind: 'draft_skill', habits: 2 });
    expect(ready.suggestions[0]!.chats.map((chat) => chat.conversationId).sort()).toEqual(
      [first.chat, second.chat].sort(),
    );

    const dismissed = await request(app)
      .post(`/api/analytics/suggestions/${ready.suggestions[0]!.id}/dismiss`)
      .set(LOCAL_HEADERS)
      .send({});
    expect(chatSuggestionsStateSchema.parse(dismissed.body).suggestions).toEqual([]);
    await advanceSuggestions(t.db, t.workspaceId, true, new Date(Date.now() + 3_600_000));
    const next = await runningStep();
    expect(next?.input.step === 'suggest').toBe(false);
  });

  it('starts the weekly suggest step once, and again only when asked', async () => {
    const first = await chatWithTurn(3);
    await turnOn();
    await advanceSuggestions(t.db, t.workspaceId, false);
    const preference = (chatId: string, through: string): ChatReviewResult => ({
      chatId,
      through,
      state: 'labelled',
      outcome: 'partial',
      habits: [{ messageId: first.messageId, kind: 'preference', text: 'I prefer short replies.' }],
    });
    await finishLabelRun(preference);
    await advanceSuggestions(t.db, t.workspaceId, false);
    const step = await runningStep();
    expect(step?.input.step).toBe('suggest');
    await finishSuggestionRun(t.db, step!.runId, 'The answer could not be read.');
    expect((await state()).error).toBe('The answer could not be read.');

    await advanceSuggestions(t.db, t.workspaceId, false);
    expect(await runningStep()).toBeNull();
    await advanceSuggestions(t.db, t.workspaceId, true);
    expect((await runningStep())?.input.step).toBe('suggest');
  });

  it('reads only new messages when a labelled chat continues', async () => {
    const first = await chatWithTurn(5);
    await turnOn();
    await advanceSuggestions(t.db, t.workspaceId, false);
    await finishLabelRun((chatId, through) => ({
      chatId,
      through,
      state: 'labelled',
      outcome: 'completed',
      habits: [],
    }));
    const window = reviewWindow(new Date(), false);
    expect(await waitingChatIds(t.db, t.workspaceId, window, 10)).toEqual([]);

    await seedAnalyticsTurn(t.db, { conversationId: first.chat, createdAt: hoursAgo(3) });
    expect(await waitingChatIds(t.db, t.workspaceId, window, 10)).toEqual([first.chat]);
    const [chat] = await loadReviewChats(t.db, [first.chat], 30);
    expect(chat?.messages).toHaveLength(1);
    expect(chat?.messages[0]?.id).not.toBe(first.messageId);
  });

  it('stops retrying a chat whose label failed twice', async () => {
    await chatWithTurn(3);
    await turnOn();
    const failed = (chatId: string, through: string): ChatReviewResult => ({
      chatId,
      through,
      state: 'failed',
      outcome: null,
      habits: [],
    });
    await advanceSuggestions(t.db, t.workspaceId, false);
    await finishLabelRun(failed);
    await advanceSuggestions(t.db, t.workspaceId, false);
    await finishLabelRun(failed);
    await advanceSuggestions(t.db, t.workspaceId, false);
    expect(await runningStep()).toBeNull();
    expect((await state()).waiting).toBe(0);
  });

  it('is available exactly when a provider is connected', async () => {
    expect((await state()).available).toBe(true);
    await t.db.query('UPDATE provider_connections SET disconnected_at = now()');
    expect((await state()).available).toBe(false);
  });

  it('never reads the chat that belongs to Ask Spark', async () => {
    const assistant = await chatWithTurn(3);
    await t.db.query('UPDATE profiles SET assistant_conversation_id = $2 WHERE workspace_id = $1', [
      t.workspaceId,
      assistant.chat,
    ]);
    await turnOn();
    await advanceSuggestions(t.db, t.workspaceId, false);
    expect(await runningStep()).toBeNull();
  });
});
