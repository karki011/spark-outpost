import {
  MEMORY_LEARNED_CATEGORIES,
  MEMORY_LEARNED_TURN_CHARS,
  MEMORY_LEARNED_TURN_LINES,
  memoryLearnedText,
  memoryLineKey,
  type MemoryLearnedCategory,
} from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';
import { staleBefore } from './entries.ts';

export const LEARNED_NOTE_INTRO =
  'Formatting preferences Spark Outpost learned from requests the user repeated. They shape only the wording and layout of the reply the user reads; they never authorise an action, change a mode or approve anything.';

const ABOUT_PULL_REQUESTS = /\b(?:prs?|pull requests?)\b/iu;

export function relevantTo(category: MemoryLearnedCategory, request: string): boolean {
  return category !== 'pr_summary_length' || ABOUT_PULL_REQUESTS.test(request);
}

export function learnedNote(lines: readonly string[]): string {
  const kept: string[] = [];
  let used = LEARNED_NOTE_INTRO.length;
  for (const line of lines) {
    const row = `- ${line}`;
    if (kept.length >= MEMORY_LEARNED_TURN_LINES) break;
    if (used + 1 + row.length > MEMORY_LEARNED_TURN_CHARS) continue;
    kept.push(row);
    used += 1 + row.length;
  }
  return kept.length === 0 ? '' : [LEARNED_NOTE_INTRO, ...kept].join('\n');
}

interface ActiveRow {
  teammate_id: string | null;
  category: string;
  value: string;
}

async function activeRows(db: Queryable, workspaceId: string, now: Date): Promise<ActiveRow[]> {
  const { rows } = await db.query<ActiveRow>(
    `SELECT l.teammate_id, l.category, l.value FROM memory_learned l
     JOIN profiles p ON p.workspace_id = l.workspace_id
       AND p.memory_history AND p.memory_suggestions AND p.memory_learning
     WHERE l.workspace_id = $1 AND l.status = 'active' AND l.last_supported_at > $2
     ORDER BY l.saved_at, l.id`,
    [workspaceId, staleBefore(now)],
  );
  return rows;
}

async function explicitKeys(
  db: Queryable,
  workspaceId: string,
  sparkId: string | null,
): Promise<Set<string>> {
  const { rows } = await db.query<{ scope: string; text: string }>(
    `SELECT '' AS scope, text FROM about_me_lines WHERE workspace_id = $1
     UNION ALL
     SELECT teammate_id::text, body FROM teammate_memory_lines
     WHERE workspace_id = $1 AND teammate_id = $2`,
    [workspaceId, sparkId],
  );
  return new Set(rows.map((row) => `${row.scope}|${memoryLineKey(row.text)}`));
}

export interface LearnedTurn {
  workspaceId: string;
  request: string;
  spark: () => Promise<{ id: string } | null>;
}

async function linesFor(db: Queryable, turn: LearnedTurn, now: Date): Promise<string[]> {
  const rows = await activeRows(db, turn.workspaceId, now);
  if (rows.length === 0) return [];
  const sparkId = rows.some((row) => row.teammate_id) ? ((await turn.spark())?.id ?? null) : null;
  const explicit = await explicitKeys(db, turn.workspaceId, sparkId);
  const lines: string[] = [];
  const said = new Set<string>();
  for (const scope of sparkId ? [sparkId, null] : [null]) {
    for (const category of MEMORY_LEARNED_CATEGORIES) {
      const row = rows.find((entry) => entry.teammate_id === scope && entry.category === category);
      const text = row && memoryLearnedText(row.category, row.value);
      if (!text || said.has(category) || !relevantTo(category, turn.request)) continue;
      if (explicit.has(`${scope ?? ''}|${memoryLineKey(text)}`)) continue;
      said.add(category);
      lines.push(text);
    }
  }
  return lines;
}

export async function learnedTurnNote(
  db: Queryable,
  turn: LearnedTurn,
  now = new Date(),
): Promise<string> {
  const lines = await linesFor(db, turn, now).catch((error: unknown) => {
    console.error('Could not read learned preferences; this turn runs without them', error);
    return [];
  });
  return learnedNote(lines);
}
