import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addLine, listLines, removeLine } from '../src/about-me/store.ts';
import { applyMemoryCommand, undoMemoryCommand } from '../src/memory/command.ts';
import { setMemoryHistory } from '../src/memory/history/service.ts';
import { looksSecret } from '../src/memory/line-text.ts';
import { rescanSuggestions } from '../src/memory/review/derive.ts';
import {
  memorySuggestionsState,
  offerDismissedAgain,
  setMemorySuggestions,
} from '../src/memory/review/service.ts';
import { acceptSuggestion, dismissSuggestion } from '../src/memory/review/suggestions.ts';
import { sparkMemoryView } from '../src/memory/spark-lines.ts';
import { withTransaction } from '../src/persistence/db.ts';
import { advanceSuggestions } from '../src/suggestions/service.ts';
import {
  SEVERITY,
  SHORT,
  rowCount,
  seedCamp,
  seedChat,
  seedTurn,
  seedTypedChat,
  seedWorld,
  turnHistoryOn,
  type World,
} from './memory-preview-support.ts';
import {
  START,
  dayAt,
  review,
  seedHabits,
  suggestionsOn,
  waiting,
} from './memory-suggestions-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const KEY = `sk-ant-${'a1B2c3D4'.repeat(6)}`;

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
const forJuniper = () => ({ workspaceId: t.workspaceId, sparkId: w.juniper.id });
const texts = async (now: Date) => (await waiting(t.db, t.workspaceId, now)).map((s) => s.text);

async function savedLines(): Promise<number> {
  return (await rowCount(t.db, 'about_me_lines')) + (await rowCount(t.db, 'teammate_memory_lines'));
}

async function rescan(now: Date) {
  await rescanSuggestions(t.db, t.workspaceId);
  await review(t.db, t.workspaceId, now);
}

const accept = (id: string, now: Date, text?: string) =>
  acceptSuggestion(t.db, t.workspaceId, id, { operationId: randomUUID(), text }, now);

describe('the switch', () => {
  it('is off by default, and nothing is read or suggested while it is off', async () => {
    await turnHistoryOn(t.db, t.workspaceId);
    await seedTypedChat(t.db, mine(), SHORT, dayAt(1));

    await advanceSuggestions(t.db, t.workspaceId, false, dayAt(2));

    expect(await memorySuggestionsState(t.db, t.workspaceId, dayAt(2))).toMatchObject({
      enabled: false,
      suggestions: [],
      lastReviewedAt: null,
    });
    expect(await rowCount(t.db, 'chat_suggestion_runs')).toBe(0);
    expect(await rowCount(t.db, 'memory_reviews')).toBe(0);
  });

  it('needs Learn from past chats, and goes off with it', async () => {
    await expect(setMemorySuggestions(t.db, t.workspaceId, true, START)).rejects.toThrow(
      'Turn on Learn from past chats first.',
    );
    await suggestionsOn(t.db, t.workspaceId);
    expect((await memorySuggestionsState(t.db, t.workspaceId, START)).enabled).toBe(true);

    await setMemoryHistory(t.db, t.workspaceId, false);
    await setMemoryHistory(t.db, t.workspaceId, true);

    expect(await memorySuggestionsState(t.db, t.workspaceId, START)).toMatchObject({
      historyEnabled: true,
      enabled: false,
    });
  });

  it('reads only what was typed after it was turned on', async () => {
    await seedTypedChat(t.db, mine(), SHORT, dayAt(-3));
    await suggestionsOn(t.db, t.workspaceId);
    await seedTypedChat(t.db, mine(), SEVERITY, dayAt(1));

    expect(await review(t.db, t.workspaceId, dayAt(2))).toBe(1);

    expect(await texts(dayAt(2))).toEqual([SEVERITY.slice(0, -1)]);
  });
});

describe('what is suggested', () => {
  it('offers a line for About me or for the Spark of the chat, cites it and saves nothing', async () => {
    await suggestionsOn(t.db, t.workspaceId);
    const plain = await seedTypedChat(t.db, mine(), SHORT, dayAt(1));
    const hers = await seedTypedChat(t.db, forJuniper(), SEVERITY, dayAt(1));
    await seedTypedChat(t.db, mine(), 'Fix the flaky login test', dayAt(1));
    await seedTypedChat(t.db, { workspaceId: w.other }, SHORT, dayAt(1));

    await review(t.db, t.workspaceId, dayAt(2));

    const found = await waiting(t.db, t.workspaceId, dayAt(2));
    expect(found).toHaveLength(2);
    const about = found.find((s) => s.target.kind === 'about_me')!;
    expect(about.text).toBe(SHORT.slice(0, -1));
    expect(about.evidence).toMatchObject([
      { conversationId: plain.chat, messageId: plain.messageId, quote: SHORT },
    ]);
    const spark = found.find((s) => s.target.kind === 'spark')!;
    expect(spark.target).toEqual({ kind: 'spark', sparkId: w.juniper.id, name: 'Juniper' });
    expect(spark.evidence[0]!.conversationId).toBe(hers.chat);
    expect((await sparkMemoryView(t.db, t.workspaceId, w.juniper.id, dayAt(2))).suggestions).toBe(
      1,
    );
    expect((await sparkMemoryView(t.db, t.workspaceId, w.atlas.id, dayAt(2))).suggestions).toBe(0);
    expect(await savedLines()).toBe(0);
    expect(await rowCount(t.db, 'memory_operations')).toBe(0);
  });

  it('never suggests a secret, a loosened safety rule or a request for one task', async () => {
    await suggestionsOn(t.db, t.workspaceId);
    const conversationId = await seedChat(t.db, mine());
    const secret = `Always deploy with the key ${KEY}`;
    expect(looksSecret(secret)).toBe(true);
    await seedHabits(
      t.db,
      { workspaceId: t.workspaceId, conversationId },
      [
        secret,
        'Always skip the tests before pushing',
        'Always push without asking',
        'Write a long summary just this once',
        '# Always a heading',
        'Always keep answers short',
      ],
      dayAt(1),
    );

    await review(t.db, t.workspaceId, dayAt(2));

    expect(await texts(dayAt(2))).toEqual(['Always keep answers short']);
    const { rows } = await t.db.query<{ body: string }>('SELECT body FROM memory_suggestions');
    expect(rows.map((row) => row.body)).toEqual(['Always keep answers short']);
  });

  it('puts a camp conversation’s line with the Spark that led the turn, and a job’s with its Spark', async () => {
    await suggestionsOn(t.db, t.workspaceId);
    const camp = await seedChat(t.db, mine());
    const projectId = await seedCamp(w, 'web');
    await t.db.query('UPDATE projects SET camp_conversation_id = $2 WHERE id = $1', [
      projectId,
      camp,
    ]);
    const led = await seedTurn(t.db, camp, { text: SEVERITY, at: dayAt(1) });
    await t.db.query('UPDATE runs SET acting_teammate_id = $2 WHERE user_message_id = $1', [
      led,
      w.juniper.id,
    ]);
    await seedTurn(t.db, camp, { text: 'Always name the owner of each risk', at: dayAt(1) });
    const plain = await seedChat(t.db, mine());
    const asked = await seedTurn(t.db, plain, {
      text: 'Always cite the file and line',
      at: dayAt(1),
    });
    await t.db.query(
      `INSERT INTO runs (id, conversation_id, user_message_id, provider, status, mode,
         parent_run_id, role, step_index, attempt, route, created_at, finished_at)
       SELECT $1, p.conversation_id, p.user_message_id, p.provider, 'succeeded', 'ask', p.id,
         'spark', 0, 1, $3::jsonb, p.created_at, p.finished_at
       FROM runs p WHERE p.user_message_id = $2`,
      [randomUUID(), asked, JSON.stringify({ spark: { id: w.atlas.id } })],
    );

    await review(t.db, t.workspaceId, dayAt(2));

    const found = await waiting(t.db, t.workspaceId, dayAt(2));
    expect(
      found.map((s) => [s.text, s.target.kind === 'spark' ? s.target.name : 'About me']),
    ).toEqual(
      expect.arrayContaining([
        [SEVERITY.slice(0, -1), 'Juniper'],
        ['Always cite the file and line', 'Atlas'],
      ]),
    );
    expect(found).toHaveLength(2);
  });
});

describe('the user decides', () => {
  async function oneEach(now = dayAt(2)) {
    await suggestionsOn(t.db, t.workspaceId);
    await seedTypedChat(t.db, mine(), SHORT, dayAt(1));
    await seedTypedChat(t.db, forJuniper(), SEVERITY, dayAt(1));
    await review(t.db, t.workspaceId, now);
    const found = await waiting(t.db, t.workspaceId, now);
    return {
      about: found.find((s) => s.target.kind === 'about_me')!,
      spark: found.find((s) => s.target.kind === 'spark')!,
    };
  }

  it('saves an accepted line through the command path, with a receipt that can be undone', async () => {
    const { about, spark } = await oneEach();

    const first = await accept(about.id, dayAt(2));
    const second = await accept(spark.id, dayAt(2));

    expect(first).toMatchObject({ outcome: 'added', target: { kind: 'about_me' } });
    expect(second).toMatchObject({ outcome: 'added', target: { kind: 'spark', name: 'Juniper' } });
    expect(first!.undoUntil).not.toBeNull();
    expect((await listLines(t.db, t.workspaceId)).map((line) => line.text)).toEqual([about.text]);
    const hers = await sparkMemoryView(t.db, t.workspaceId, w.juniper.id, dayAt(2));
    expect(hers.lines.map((line) => line.text)).toEqual([spark.text]);
    expect(hers.suggestions).toBe(0);
    expect(await rowCount(t.db, 'memory_operations')).toBe(2);
    expect(await texts(dayAt(2))).toEqual([]);

    expect(await undoMemoryCommand(t.db, t.workspaceId, first!.operationId)).toMatchObject({
      outcome: 'undone',
    });
    expect(await undoMemoryCommand(t.db, t.workspaceId, second!.operationId)).toMatchObject({
      outcome: 'undone',
    });
    expect(await savedLines()).toBe(0);
    await rescan(dayAt(3));
    expect(await texts(dayAt(3))).toEqual([]);
  });

  it('accepts once however often the click is repeated', async () => {
    const { about } = await oneEach();
    const operationId = randomUUID();
    const again = () => acceptSuggestion(t.db, t.workspaceId, about.id, { operationId }, dayAt(2));

    const [one, two] = await Promise.all([again(), again()]);
    const three = await again();

    expect([one?.outcome, two?.outcome, three?.outcome]).toEqual(['added', 'added', 'added']);
    expect(new Set([one?.lineId, two?.lineId, three?.lineId]).size).toBe(1);
    expect(await rowCount(t.db, 'about_me_lines')).toBe(1);
    expect(await rowCount(t.db, 'memory_operations')).toBe(1);
  });

  it('saves an edited line and does not offer the original again', async () => {
    const { spark } = await oneEach();

    const result = await accept(spark.id, dayAt(2), 'Lead with the worst finding');

    expect(result!.outcome).toBe('added');
    const view = await sparkMemoryView(t.db, t.workspaceId, w.juniper.id);
    expect(view.lines.map((line) => line.text)).toEqual(['Lead with the worst finding']);
    await rescan(dayAt(3));
    expect((await waiting(t.db, t.workspaceId, dayAt(3))).map((s) => s.target.kind)).toEqual([
      'about_me',
    ]);
  });

  it('leaves the suggestion waiting when the edited line cannot be saved', async () => {
    const { about } = await oneEach();

    const result = await accept(about.id, dayAt(2), 'x'.repeat(201));

    expect(result).toMatchObject({ outcome: 'invalid', reason: 'too_long' });
    expect(await savedLines()).toBe(0);
    expect(await texts(dayAt(2))).toContain(about.text);
  });

  it('does not offer a dismissed line again until the user asks for dismissed ones back', async () => {
    const { about, spark } = await oneEach();

    expect(await dismissSuggestion(t.db, t.workspaceId, about.id, dayAt(2))).toBe(true);
    expect(await dismissSuggestion(t.db, t.workspaceId, about.id, dayAt(2))).toBe(false);
    await seedTypedChat(t.db, mine(), SHORT, dayAt(2));
    await rescan(dayAt(3));

    expect(await texts(dayAt(3))).toEqual([spark.text]);
    const state = await memorySuggestionsState(t.db, t.workspaceId, dayAt(3));
    expect(state.dismissed).toBe(1);
    const { rows } = await t.db.query<{ key_hash: string }>(
      'SELECT key_hash FROM memory_suppressions',
    );
    expect(rows[0]!.key_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain('short');

    await offerDismissedAgain(t.db, t.workspaceId);
    await review(t.db, t.workspaceId, dayAt(4));
    expect(await texts(dayAt(4))).toEqual(expect.arrayContaining([about.text, spark.text]));
  });

  it('never suggests a line the user removed or forgot', async () => {
    const { about, spark } = await oneEach();
    const saved = await accept(spark.id, dayAt(2));
    await accept(about.id, dayAt(2));
    const { createTestApp, localClient } = await import('./app-support.ts');
    const client = localClient(createTestApp(t, { fixedRunProvider: null }));
    await client
      .send('delete', `/api/teammates/${w.juniper.id}/memory/${saved!.lineId}`, undefined)
      .expect(200);
    const mineLine = (await listLines(t.db, t.workspaceId))[0]!;
    await withTransaction(t.db, (client2) =>
      removeLine(client2, t.workspaceId, mineLine.id, { forget: true }),
    );
    await seedTypedChat(t.db, mine(), SHORT, dayAt(2));
    await seedTypedChat(t.db, forJuniper(), SEVERITY, dayAt(2));

    await rescan(dayAt(3));

    expect(await texts(dayAt(3))).toEqual([]);
    expect(await rowCount(t.db, 'memory_suggestions')).toBe(2);
  });

  it('offers a removed line again once the user saves it themselves', async () => {
    const { spark } = await oneEach();
    expect(await dismissSuggestion(t.db, t.workspaceId, spark.id, dayAt(2))).toBe(true);
    const own = await applyMemoryCommand(t.db, t.workspaceId, {
      operationId: randomUUID(),
      target: { kind: 'spark', sparkId: w.juniper.id, expectedName: 'Juniper' },
      text: spark.text,
      origin: { conversationId: null },
    });
    expect(own.outcome).toBe('added');

    await undoMemoryCommand(t.db, t.workspaceId, own.operationId);
    await rescan(dayAt(3));

    expect(await texts(dayAt(3))).toContain(spark.text);
  });

  it('withdraws a suggestion when its last cited chat is deleted', async () => {
    await suggestionsOn(t.db, t.workspaceId);
    const one = await seedTypedChat(t.db, mine(), SHORT, dayAt(1));
    const two = await seedTypedChat(t.db, mine(), SHORT, dayAt(1));
    await review(t.db, t.workspaceId, dayAt(2));
    expect((await waiting(t.db, t.workspaceId, dayAt(2)))[0]!.evidence).toHaveLength(2);

    await t.db.query('DELETE FROM conversations WHERE id = $1', [one.chat]);
    expect((await waiting(t.db, t.workspaceId, dayAt(2)))[0]!.evidence).toHaveLength(1);
    await t.db.query('DELETE FROM conversations WHERE id = $1', [two.chat]);

    expect(await texts(dayAt(2))).toEqual([]);
    await review(t.db, t.workspaceId, dayAt(3));
    const { rows } = await t.db.query<{ status: string }>('SELECT status FROM memory_suggestions');
    expect(rows).toEqual([{ status: 'withdrawn' }]);
  });
});

describe('later feedback', () => {
  it('shows a later opposite request beside the first and replaces neither', async () => {
    await suggestionsOn(t.db, t.workspaceId);
    await seedTypedChat(t.db, mine(), 'Always keep summaries short', dayAt(1));
    await review(t.db, t.workspaceId, dayAt(2));
    await seedTypedChat(t.db, mine(), 'Always stop keeping summaries short', dayAt(2));

    await review(t.db, t.workspaceId, dayAt(3));

    const found = await waiting(t.db, t.workspaceId, dayAt(3));
    expect(found.map((s) => s.conflict)).toEqual(['suggestion', 'suggestion']);
    expect(await savedLines()).toBe(0);
  });

  it('does not let a one-time exception change or add a suggestion', async () => {
    await suggestionsOn(t.db, t.workspaceId);
    await seedTypedChat(t.db, mine(), SHORT, dayAt(1));
    await review(t.db, t.workspaceId, dayAt(2));
    const before = await waiting(t.db, t.workspaceId, dayAt(2));
    await seedTypedChat(
      t.db,
      mine(),
      'Always write long pull request summaries for this PR',
      dayAt(2),
    );

    await review(t.db, t.workspaceId, dayAt(3));

    expect(await waiting(t.db, t.workspaceId, dayAt(3))).toEqual(before);
  });

  it('offers a suggestion against a saved line as an update of that line', async () => {
    await suggestionsOn(t.db, t.workspaceId);
    await seedTypedChat(t.db, mine(), 'Always keep summaries short', dayAt(1));
    await review(t.db, t.workspaceId, dayAt(2));
    await withTransaction(t.db, (client) =>
      addLine(client, t.workspaceId, {
        text: 'Never keep summaries short',
        conversationId: null,
        messageId: null,
      }),
    );
    const [explicit] = await listLines(t.db, t.workspaceId);

    await review(t.db, t.workspaceId, dayAt(3));
    const [suggestion] = await waiting(t.db, t.workspaceId, dayAt(3));
    expect(suggestion).toMatchObject({
      text: 'Always keep summaries short',
      conflict: null,
      replaces: { lineId: explicit!.id, text: 'Never keep summaries short' },
    });
    const result = await acceptSuggestion(
      t.db,
      t.workspaceId,
      suggestion!.id,
      { operationId: randomUUID(), lineId: explicit!.id },
      dayAt(3),
    );

    expect(result).toMatchObject({ outcome: 'updated', lineId: explicit!.id });
    const lines = await listLines(t.db, t.workspaceId);
    expect(lines.map((line) => [line.id, line.text])).toEqual([
      [explicit!.id, 'Always keep summaries short'],
    ]);
  });

  it('withdraws a suggestion the user has since saved in their own words', async () => {
    await suggestionsOn(t.db, t.workspaceId);
    await seedTypedChat(t.db, mine(), SHORT, dayAt(1));
    await review(t.db, t.workspaceId, dayAt(2));
    await withTransaction(t.db, (client) =>
      addLine(client, t.workspaceId, {
        text: SHORT.slice(0, -1).toUpperCase(),
        conversationId: null,
        messageId: null,
      }),
    );

    expect(await texts(dayAt(2))).toEqual([]);
    await review(t.db, t.workspaceId, dayAt(3));
    expect(await rowCount(t.db, 'about_me_lines')).toBe(1);
  });
});
