import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resumePreview, startPreview, stopPreview } from '../src/memory/history/service.ts';
import { saveReviews } from '../src/persistence/chat-reviews.ts';
import { startSuggestionRun } from '../src/persistence/chat-suggestions.ts';
import { deleteConversation } from '../src/persistence/conversation-actions.ts';
import { setSparkPaused } from '../src/persistence/spark-pause.ts';
import { settleSuggestionRun } from '../src/suggestions/execute.ts';
import { parseReviewReply } from '../src/suggestions/review-parse.ts';
import { advanceSuggestions } from '../src/suggestions/service.ts';
import {
  HISTORY_HABITS,
  SEVERITY,
  SHORT,
  answerLabel,
  beginPreview,
  currentPreview,
  daysAgo,
  drainLabels,
  everySentChat,
  labelReply,
  rowCount,
  runningLabel,
  seedChat,
  seedHistory,
  seedTurn,
  seedTypedChat,
  seedWorld,
  turnHistoryOn,
  type World,
} from './memory-preview-support.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let w: World;

beforeEach(async () => {
  t = await createTestDb();
  w = await seedWorld(t.db, t.workspaceId);
});

afterEach(async () => {
  await t.cleanup();
});

const mine = () => ({ workspaceId: t.workspaceId });

describe('a preview that is interrupted', () => {
  it('stops and resumes without reading a chat twice', async () => {
    await seedHistory(w);
    await turnHistoryOn(t.db, t.workspaceId);
    await beginPreview(t.db, t.workspaceId);
    await answerLabel(t.db, t.workspaceId);
    const inFlight = await runningLabel(t.db, t.workspaceId);

    await stopPreview(t.db, t.workspaceId);
    await settleSuggestionRun(t.db, inFlight!.runId, await labelReply(t.db, inFlight!.sent), null);

    expect(await runningLabel(t.db, t.workspaceId)).toBeNull();
    expect(await currentPreview(t.db, t.workspaceId)).toMatchObject({
      status: 'stopped',
      coverage: { chats: 28, read: 12, left: 16 },
    });
    await advanceSuggestions(t.db, t.workspaceId, false);
    expect(await runningLabel(t.db, t.workspaceId)).toBeNull();

    await resumePreview(t.db, t.workspaceId);
    await advanceSuggestions(t.db, t.workspaceId, false);
    await drainLabels(t.db, t.workspaceId);

    const sent = await everySentChat(t.db, t.workspaceId);
    expect(new Set(sent).size).toBe(sent.length);
    expect(await currentPreview(t.db, t.workspaceId)).toMatchObject({
      status: 'finished',
      coverage: { read: 28, left: 0 },
      candidateCount: 3,
    });
  });

  it('survives a crash after the labels were saved, with no second habit or candidate', async () => {
    await seedHistory(w);
    await turnHistoryOn(t.db, t.workspaceId);
    await beginPreview(t.db, t.workspaceId);
    const label = (await runningLabel(t.db, t.workspaceId))!;
    const reply = await labelReply(t.db, label.sent);
    await saveReviews(t.db, t.workspaceId, parseReviewReply(reply, label.sent));
    const habits = await rowCount(t.db, 'chat_review_habits');
    expect(habits).toBeGreaterThan(0);

    await settleSuggestionRun(t.db, label.runId, reply, null);
    await drainLabels(t.db, t.workspaceId);

    expect(await rowCount(t.db, 'chat_reviews')).toBe(28);
    const done = await currentPreview(t.db, t.workspaceId);
    expect(done.candidateCount).toBe(3);
    expect(await rowCount(t.db, 'chat_review_habits')).toBe(HISTORY_HABITS);
    expect(await rowCount(t.db, 'memory_preview_candidates')).toBe(3);
    const sent = await everySentChat(t.db, t.workspaceId);
    expect(new Set(sent).size).toBe(sent.length);
  });

  it('picks up after a run that never came back', async () => {
    await seedHistory(w);
    await turnHistoryOn(t.db, t.workspaceId);
    await beginPreview(t.db, t.workspaceId);
    const lost = (await runningLabel(t.db, t.workspaceId))!;
    await t.db.query(
      `UPDATE runs SET status = 'failed', finished_at = now() - interval '5 minutes' WHERE id = $1`,
      [lost.runId],
    );

    await advanceSuggestions(t.db, t.workspaceId, false);
    await advanceSuggestions(t.db, t.workspaceId, false);
    await drainLabels(t.db, t.workspaceId);

    expect(await currentPreview(t.db, t.workspaceId)).toMatchObject({
      status: 'finished',
      coverage: { chats: 28, read: 28, left: 0 },
      candidateCount: 3,
    });
    expect(await rowCount(t.db, 'chat_review_habits')).toBe(HISTORY_HABITS);
  });

  it('lets only one of two workers start a batch, and refuses a stale claim', async () => {
    await seedHistory(w);
    await turnHistoryOn(t.db, t.workspaceId);
    await startPreview(t.db, t.workspaceId, { range: 'all', includeArchived: false });

    await Promise.all([
      advanceSuggestions(t.db, t.workspaceId, false),
      advanceSuggestions(t.db, t.workspaceId, false),
    ]);

    const { rows } = await t.db.query(
      `SELECT 1 FROM chat_suggestion_runs WHERE status = 'running'`,
    );
    expect(rows).toHaveLength(1);
    const first = (await answerLabel(t.db, t.workspaceId))!;
    await drainLabels(t.db, t.workspaceId);

    const again = await startSuggestionRun(t.db, t.workspaceId, {
      provider: 'claude',
      model: null,
      modelLabel: null,
      effort: null,
      prompt: 'stale',
      input: { step: 'label', refresh: false, sent: first.sent, previewId: first.previewId! },
    });

    expect(again).toBeNull();
    const sent = await everySentChat(t.db, t.workspaceId);
    expect(new Set(sent).size).toBe(sent.length);
  });

  it('waits while no provider is connected and counts a chat the provider could not read', async () => {
    await seedHistory(w);
    await turnHistoryOn(t.db, t.workspaceId);
    await t.db.query(
      'UPDATE provider_connections SET disconnected_at = now() WHERE workspace_id = $1',
      [t.workspaceId],
    );
    await beginPreview(t.db, t.workspaceId);

    expect(await runningLabel(t.db, t.workspaceId)).toBeNull();
    expect(await currentPreview(t.db, t.workspaceId)).toMatchObject({
      status: 'running',
      waitingOn: 'no_provider',
      coverage: { read: 0, left: 28 },
    });

    await connectCliProvider(t, 'claude');
    await advanceSuggestions(t.db, t.workspaceId, false);
    const failing = (await runningLabel(t.db, t.workspaceId))!;
    await settleSuggestionRun(t.db, failing.runId, null, 'The provider is not signed in.');
    expect(await currentPreview(t.db, t.workspaceId)).toMatchObject({
      status: 'running',
      error: 'The provider is not signed in.',
      coverage: { read: 0, left: 28 },
    });

    await advanceSuggestions(t.db, t.workspaceId, false);
    const retry = (await runningLabel(t.db, t.workspaceId))!;
    expect(retry.sent.map((chat) => chat.chatId)).toEqual(failing.sent.map((chat) => chat.chatId));
    await settleSuggestionRun(t.db, retry.runId, null, 'The provider is not signed in.');
    await advanceSuggestions(t.db, t.workspaceId, false);
    await drainLabels(t.db, t.workspaceId);

    expect(await currentPreview(t.db, t.workspaceId)).toMatchObject({
      status: 'finished',
      coverage: { chats: 28, read: 22, unreadable: 6, left: 0 },
    });
  });

  it('holds while Spark is paused', async () => {
    await seedHistory(w);
    await turnHistoryOn(t.db, t.workspaceId);
    await setSparkPaused(t.db, t.workspaceId, true);
    await beginPreview(t.db, t.workspaceId);

    expect(await runningLabel(t.db, t.workspaceId)).toBeNull();
    expect((await currentPreview(t.db, t.workspaceId)).waitingOn).toBe('paused');

    await setSparkPaused(t.db, t.workspaceId, false);
    await advanceSuggestions(t.db, t.workspaceId, false);
    expect(await runningLabel(t.db, t.workspaceId)).not.toBeNull();
  });

  it('reads a message typed during the backfill, and only that message', async () => {
    const history = await seedHistory(w);
    await turnHistoryOn(t.db, t.workspaceId);
    await beginPreview(t.db, t.workspaceId);
    const first = (await answerLabel(t.db, t.workspaceId))!;
    const edited = first.sent[0]!.chatId;
    const added = await seedTurn(t.db, edited, {
      text: 'Always write commit subjects in the imperative.',
      at: new Date(),
    });
    const fresh = await seedTypedChat(t.db, mine(), SHORT, new Date());

    const later = await drainLabels(t.db, t.workspaceId);

    const again = later.flatMap((label) => label.sent).filter((chat) => chat.chatId === edited);
    expect(again).toHaveLength(1);
    expect(again[0]!.messageIds).toEqual([added]);
    const done = await currentPreview(t.db, t.workspaceId);
    expect(done.coverage).toMatchObject({ chats: 29, read: 29, left: 0 });
    expect(done.candidateCount).toBe(4);
    expect((await everySentChat(t.db, t.workspaceId)).includes(fresh.chat)).toBe(true);
    expect(history.quiet).toHaveLength(16);
  });

  it('drops the evidence of a deleted chat, and a candidate with none left', async () => {
    const history = await seedHistory(w);
    await turnHistoryOn(t.db, t.workspaceId);
    await beginPreview(t.db, t.workspaceId);
    await drainLabels(t.db, t.workspaceId);

    await deleteConversation(t.db, t.workspaceId, history.atlasChat);
    await deleteConversation(t.db, t.workspaceId, history.juniperChats[0]!);

    const done = await currentPreview(t.db, t.workspaceId);
    expect(done.candidateCount).toBe(2);
    const sparks = done.candidates.flatMap((candidate) =>
      candidate.target.kind === 'spark' ? [candidate] : [],
    );
    expect(sparks).toHaveLength(1);
    expect(sparks[0]!.evidence.map((row) => row.conversationId).sort()).toEqual(
      history.juniperChats.slice(1).sort(),
    );
    const { rows } = await t.db.query(
      `SELECT 1 FROM memory_preview_evidence e JOIN chat_review_habits k ON k.id = e.habit_id
       WHERE k.conversation_id = ANY($1::uuid[])`,
      [[history.atlasChat, history.juniperChats[0]]],
    );
    expect(rows).toHaveLength(0);
  });

  it('keeps to the picked range and reads archived chats only when asked', async () => {
    const old = await seedTypedChat(t.db, mine(), SHORT, daysAgo(60));
    const long = await seedChat(t.db, mine());
    const before = await seedTurn(t.db, long, { text: SEVERITY, at: daysAgo(40) });
    const within = await seedTurn(t.db, long, { text: SHORT, at: daysAgo(2) });
    const archived = await seedTypedChat(t.db, { ...mine(), archived: true }, SHORT, daysAgo(3));
    await turnHistoryOn(t.db, t.workspaceId);

    await beginPreview(t.db, t.workspaceId, { range: '30d' });
    const recent = (await drainLabels(t.db, t.workspaceId)).flatMap((label) => label.sent);
    expect(recent.map((chat) => chat.chatId)).toEqual([long]);
    expect(recent[0]!.messageIds).toEqual([within]);
    expect(recent[0]!.messageIds).not.toContain(before);

    await beginPreview(t.db, t.workspaceId, { range: 'all', includeArchived: true });
    await drainLabels(t.db, t.workspaceId);
    const sent = await everySentChat(t.db, t.workspaceId);
    expect(sent.filter((chat) => chat === long)).toHaveLength(1);
    expect(sent).toContain(old.chat);
    expect(sent).toContain(archived.chat);
    expect((await currentPreview(t.db, t.workspaceId)).coverage).toMatchObject({
      chats: 3,
      read: 3,
    });
  });
});

describe('one reader', () => {
  it('uses labels Suggestions from chats already made, with no second read', async () => {
    const history = await seedHistory(w);
    await t.db.query('UPDATE profiles SET chat_suggestions = true WHERE workspace_id = $1', [
      t.workspaceId,
    ]);
    await advanceSuggestions(t.db, t.workspaceId, true);
    await t.db.query('UPDATE profiles SET chat_suggestions = false WHERE workspace_id = $1', [
      t.workspaceId,
    ]);
    const fromSuggestions = (await answerLabel(t.db, t.workspaceId))!;
    expect(fromSuggestions.previewId).toBeNull();
    expect(await runningLabel(t.db, t.workspaceId)).toBeNull();

    await turnHistoryOn(t.db, t.workspaceId);
    await startPreview(t.db, t.workspaceId, { range: 'all', includeArchived: false });
    expect((await currentPreview(t.db, t.workspaceId)).coverage.read).toBe(
      fromSuggestions.sent.length,
    );
    expect((await currentPreview(t.db, t.workspaceId)).candidateCount).toBeGreaterThan(0);
    await advanceSuggestions(t.db, t.workspaceId, false);
    await drainLabels(t.db, t.workspaceId);

    const sent = await everySentChat(t.db, t.workspaceId);
    expect(new Set(sent).size).toBe(sent.length);
    expect(sent).toHaveLength(28);
    expect((await currentPreview(t.db, t.workspaceId)).candidateCount).toBe(3);

    await t.db.query('UPDATE profiles SET chat_suggestions = true WHERE workspace_id = $1', [
      t.workspaceId,
    ]);
    await advanceSuggestions(t.db, t.workspaceId, true);
    const next = await runningLabel(t.db, t.workspaceId);
    expect(next).toBeNull();
    expect(history.plain).toHaveLength(8);
  });
});
