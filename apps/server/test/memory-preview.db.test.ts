import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  memoryHistoryState,
  memoryInventory,
  resumePreview,
  setMemoryHistory,
  startPreview,
} from '../src/memory/history/service.ts';
import { settleSuggestionRun } from '../src/suggestions/execute.ts';
import { advanceSuggestions } from '../src/suggestions/service.ts';
import {
  HISTORY_BATCHES,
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

const mine = () => ({ workspaceId: t.workspaceId });

describe('the switch', () => {
  it('is off by default, and nothing is read or started while it is off', async () => {
    await seedTypedChat(t.db, mine(), SHORT, daysAgo(1));

    expect(await memoryHistoryState(t.db, t.workspaceId)).toMatchObject({
      enabled: false,
      preview: null,
    });
    await expect(
      startPreview(t.db, t.workspaceId, { range: 'all', includeArchived: false }),
    ).rejects.toThrow('Turn on Learn from past chats first.');
    await advanceSuggestions(t.db, t.workspaceId, false);
    expect(await rowCount(t.db, 'chat_suggestion_runs')).toBe(0);
    expect(await rowCount(t.db, 'memory_previews')).toBe(0);
  });

  it('stops a running preview when it is turned off', async () => {
    await seedHistory(w);
    await turnHistoryOn(t.db, t.workspaceId);
    await beginPreview(t.db, t.workspaceId);
    await answerLabel(t.db, t.workspaceId);
    const inFlight = await runningLabel(t.db, t.workspaceId);

    await setMemoryHistory(t.db, t.workspaceId, false);
    await settleSuggestionRun(t.db, inFlight!.runId, await labelReply(t.db, inFlight!.sent), null);

    expect(await runningLabel(t.db, t.workspaceId)).toBeNull();
    expect((await currentPreview(t.db, t.workspaceId)).status).toBe('stopped');
    await expect(resumePreview(t.db, t.workspaceId)).rejects.toThrow();
  });
});

describe('the inventory', () => {
  it('counts chats, Sparks and exclusions from the database alone', async () => {
    const history = await seedHistory(w);
    const assistant = (await seedTypedChat(t.db, mine(), SHORT, daysAgo(1))).chat;
    await t.db.query('UPDATE profiles SET assistant_conversation_id = $2 WHERE workspace_id = $1', [
      t.workspaceId,
      assistant,
    ]);
    await seedTypedChat(t.db, { ...mine(), sessionType: 'terminal' }, SHORT, daysAgo(1));
    await seedTypedChat(t.db, { ...mine(), kind: 'crew' }, SHORT, daysAgo(1));
    const campChat = (await seedTypedChat(t.db, mine(), SHORT, daysAgo(1))).chat;
    await t.db.query('UPDATE projects SET camp_conversation_id = $2 WHERE name = $1', [
      'web',
      campChat,
    ]);
    await seedTypedChat(t.db, { ...mine(), archived: true }, SHORT, daysAgo(1));
    const relayed = await seedChat(t.db, mine());
    await seedTurn(t.db, relayed, { text: SHORT, at: daysAgo(1), source: 'chat' });
    await seedTypedChat(t.db, mine(), SHORT, daysAgo(45));
    const busy = await seedChat(t.db, mine());
    await seedTurn(t.db, busy, { text: SHORT, at: daysAgo(0.01), status: 'running' });

    const all = await memoryInventory(t.db, t.workspaceId, {
      range: 'all',
      includeArchived: false,
    });

    expect(all.coverage).toMatchObject({ chats: 29, read: 0, left: 29, unreadable: 0 });
    expect(
      Object.fromEntries(all.coverage.exclusions.map((row) => [row.reason, row.chats])),
    ).toEqual({
      assistant: 1,
      terminal: 1,
      builder: 1,
      camp_conversation: 1,
      archived: 1,
      not_typed: 1,
      working: 1,
    });
    expect(all.destinations).toEqual([
      { target: { kind: 'about_me' }, chats: 25 },
      { target: { kind: 'spark', sparkId: w.juniper.id, name: 'Juniper' }, chats: 3 },
      { target: { kind: 'spark', sparkId: w.atlas.id, name: 'Atlas' }, chats: 1 },
    ]);
    expect(all.messages).toBe(29);
    expect(all.estimate).toMatchObject({ chats: 29, batches: 5, provider: 'claude' });
    expect(all.estimate.inputTokens).toBeGreaterThan(0);

    const recent = await memoryInventory(t.db, t.workspaceId, {
      range: '30d',
      includeArchived: true,
    });
    expect(recent.coverage.chats).toBe(29);
    expect(recent.coverage.exclusions).toContainEqual({ reason: 'before_range', chats: 1 });
    expect(recent.coverage.exclusions.some((row) => row.reason === 'archived')).toBe(false);

    expect(history.plain).toHaveLength(8);
    expect(await rowCount(t.db, 'chat_suggestion_runs')).toBe(0);
    expect(await rowCount(t.db, 'chat_reviews')).toBe(0);
  });
});

describe('the estimate', () => {
  const choice = { range: 'all' as const, includeArchived: false };

  it('is a floor until a label run of this model was recorded, then follows what they cost', async () => {
    await seedHistory(w);
    await turnHistoryOn(t.db, t.workspaceId);

    const before = await memoryInventory(t.db, t.workspaceId, choice);
    expect(before.estimate.costBasis).toBe('floor');
    expect(before.estimate.costUsd).toBeLessThan(0.05);

    await beginPreview(t.db, t.workspaceId);
    const labels = await drainLabels(t.db, t.workspaceId);
    const costs = [0.158, 0.044, 0.038, 0.041, 0.04];
    for (const [index, label] of labels.entries()) {
      await t.db.query('UPDATE runs SET cost_usd = $2 WHERE id = $1', [label.runId, costs[index]]);
    }
    await seedTypedChat(t.db, mine(), SHORT, daysAgo(0.5));
    await seedTypedChat(t.db, mine(), SHORT, daysAgo(0.4));

    const after = await memoryInventory(t.db, t.workspaceId, choice);
    const real = after.estimate.batches * 0.041;
    expect(after.estimate.batches).toBeGreaterThan(0);
    expect(after.estimate.costBasis).toBe('recorded');
    expect(after.estimate.costUsd).toBeGreaterThanOrEqual(real);
    expect(after.estimate.costUsd).toBeLessThan(2 * real);

    const elsewhere = await memoryInventory(t.db, w.other, choice);
    expect(elsewhere.estimate.costBasis).toBe('floor');
  });

  it('ignores label runs of another model and runs with no recorded cost', async () => {
    await seedHistory(w);
    await turnHistoryOn(t.db, t.workspaceId);
    await beginPreview(t.db, t.workspaceId);
    const labels = await drainLabels(t.db, t.workspaceId);
    await t.db.query('UPDATE runs SET cost_usd = 0.04 WHERE id = $1', [labels[0]!.runId]);
    await t.db.query(
      `UPDATE chat_suggestion_runs SET model = 'some-other-model' WHERE run_id = $1`,
      [labels[0]!.runId],
    );
    await seedTypedChat(t.db, mine(), SHORT, daysAgo(0.5));

    const inventory = await memoryInventory(t.db, t.workspaceId, choice);

    expect(inventory.estimate.costBasis).toBe('floor');
  });
});

describe('a preview', () => {
  it('reads every chat once, keeps each Spark’s candidates to that Spark and saves nothing', async () => {
    const history = await seedHistory(w);
    await turnHistoryOn(t.db, t.workspaceId);
    await beginPreview(t.db, t.workspaceId);

    const batches = await drainLabels(t.db, t.workspaceId);

    const sent = await everySentChat(t.db, t.workspaceId);
    expect(batches).toHaveLength(HISTORY_BATCHES);
    expect(sent).toHaveLength(28);
    expect(new Set(sent).size).toBe(28);
    const done = await currentPreview(t.db, t.workspaceId);
    expect(done).toMatchObject({
      status: 'finished',
      reading: false,
      coverage: { chats: 28, read: 28, left: 0, unreadable: 0 },
      candidateCount: 3,
    });
    const byTarget = (name: string | null) =>
      done.candidates.filter((candidate) =>
        name === null
          ? candidate.target.kind === 'about_me'
          : candidate.target.kind === 'spark' && candidate.target.name === name,
      );
    expect(byTarget(null)).toHaveLength(1);
    expect(byTarget(null)[0]).toMatchObject({
      text: SHORT.replace(/\.$/, ''),
      alreadySaved: false,
    });
    expect(byTarget(null)[0]!.evidence).toHaveLength(5);
    expect(byTarget(null)[0]!.evidence[0]!.quote).toBe(SHORT);
    expect(new Set(byTarget(null)[0]!.evidence.map((row) => row.conversationId)).size).toBe(5);
    expect(
      byTarget('Juniper')[0]!
        .evidence.map((row) => row.conversationId)
        .sort(),
    ).toEqual([...history.juniperChats].sort());
    expect(byTarget('Atlas')[0]!.evidence.map((row) => row.conversationId)).toEqual([
      history.atlasChat,
    ]);

    expect(await rowCount(t.db, 'teammate_memory_lines')).toBe(0);
    expect(await rowCount(t.db, 'about_me_lines')).toBe(0);
    expect(await rowCount(t.db, 'memory_operations')).toBe(0);
    expect(await everySentChat(t.db, w.other)).toEqual([]);
    const { rows } = await t.db.query('SELECT 1 FROM chat_reviews WHERE workspace_id = $1', [
      w.other,
    ]);
    expect(rows).toHaveLength(0);
  });

  it('keeps a reused Spark name in another workspace apart', async () => {
    await seedHistory(w);
    await turnHistoryOn(t.db, w.other);
    await beginPreview(t.db, w.other);
    await drainLabels(t.db, w.other);

    const { preview: theirs } = await memoryHistoryState(t.db, w.other);
    expect(theirs?.coverage).toMatchObject({ chats: 4, read: 4 });
    expect(theirs?.candidates.map((candidate) => candidate.target)).toEqual([
      { kind: 'spark', sparkId: w.otherJuniper.id, name: 'Juniper' },
    ]);
    expect(await everySentChat(t.db, t.workspaceId)).toEqual([]);
  });
});
