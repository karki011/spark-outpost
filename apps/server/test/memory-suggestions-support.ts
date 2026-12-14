import { randomUUID } from 'node:crypto';
import type { MemorySuggestion } from '@spark-outpost/contracts';
import { memorySuggestionsState, setMemorySuggestions } from '../src/memory/review/service.ts';
import type { Db } from '../src/persistence/db.ts';
import { settleSuggestionRun } from '../src/suggestions/execute.ts';
import { advanceSuggestions } from '../src/suggestions/service.ts';
import { labelReply, runningLabel, turnHistoryOn } from './memory-preview-support.ts';

const DAY_MS = 24 * 3_600_000;

export const START = new Date(2026, 0, 5, 9, 0, 0);

export const dayAt = (days: number, from = START) => new Date(from.getTime() + days * DAY_MS);

export async function suggestionsOn(db: Db, workspaceId: string, now = START): Promise<void> {
  await turnHistoryOn(db, workspaceId);
  await setMemorySuggestions(db, workspaceId, true, now);
}

export async function review(db: Db, workspaceId: string, now: Date): Promise<number> {
  await advanceSuggestions(db, workspaceId, false, now);
  let batches = 0;
  for (;;) {
    const label = await runningLabel(db, workspaceId);
    if (!label) return batches;
    batches += 1;
    await settleSuggestionRun(db, label.runId, await labelReply(db, label.sent), null, now);
  }
}

export async function waiting(db: Db, workspaceId: string, now: Date): Promise<MemorySuggestion[]> {
  return (await memorySuggestionsState(db, workspaceId, now)).suggestions;
}

export async function seedHabits(
  db: Db,
  chat: { workspaceId: string; conversationId: string },
  texts: readonly string[],
  at: Date,
): Promise<void> {
  await db.query(
    `INSERT INTO chat_reviews (conversation_id, workspace_id, prompt_version, state, outcome,
       reviewed_through, labelled_through)
     VALUES ($1, $2, 1, 'labelled', 'completed', $3, $3)
     ON CONFLICT (conversation_id) DO NOTHING`,
    [chat.conversationId, chat.workspaceId, at],
  );
  const ids = texts.map(() => randomUUID());
  const messages = texts.map(() => randomUUID());
  await db.query(
    `INSERT INTO messages (id, conversation_id, role, content, created_at)
     SELECT m.id, $1, 'user', m.text, $4::timestamptz + (m.n * interval '1 second')
     FROM unnest($2::uuid[], $3::text[]) WITH ORDINALITY AS m (id, text, n)`,
    [chat.conversationId, messages, texts, at],
  );
  await db.query(
    `INSERT INTO chat_review_habits (id, workspace_id, conversation_id, message_id, kind, text,
       created_at)
     SELECT h.id, $2, $1, h.message, 'preference', h.text,
       $6::timestamptz + (h.n * interval '1 second')
     FROM unnest($3::uuid[], $4::uuid[], $5::text[]) WITH ORDINALITY AS h (id, message, text, n)`,
    [chat.conversationId, chat.workspaceId, ids, messages, texts, at],
  );
}

export async function tableCounts(db: Db, tables: readonly string[]) {
  const counts: Record<string, number> = {};
  for (const table of tables) {
    const { rows } = await db.query<{ rows: number }>(`SELECT count(*)::int AS rows FROM ${table}`);
    counts[table] = rows[0]!.rows;
  }
  return counts;
}
