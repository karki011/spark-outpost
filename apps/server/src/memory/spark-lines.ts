import {
  MEMORY_LINE_MAX_LENGTH,
  SPARK_MEMORY_MAX_CHARS,
  SPARK_MEMORY_MAX_LINES,
  type SparkMemoryLine,
  type SparkMemorySource,
  type SparkMemoryView,
} from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { learnedEntries } from './learned/entries.ts';
import { memoryLearningEnabled } from './learned/store.ts';
import { storedLines, usedChars, type LineOwner } from './line-store.ts';
import { looksSecret } from './line-text.ts';
import { sparkSuggestionCount } from './review/sweep.ts';

interface LineRow {
  id: string;
  body: string;
  source: SparkMemorySource;
  conversation_id: string | null;
  conversation_title: string | null;
  revision: number;
  created_at: Date;
  updated_at: Date;
}

export function sparkLines(workspaceId: string, sparkId: string): LineOwner {
  return { workspaceId, kind: 'spark', id: sparkId };
}

export async function sendableSparkLines(
  db: Queryable,
  workspaceId: string,
  sparkId: string,
): Promise<string[]> {
  const stored = await storedLines(db, sparkLines(workspaceId, sparkId));
  return stored.map((line) => line.body).filter((body) => !looksSecret(body));
}

function toLine(row: LineRow): SparkMemoryLine {
  return {
    id: row.id,
    text: row.body,
    source: row.source,
    conversationId: row.conversation_id,
    conversationTitle: row.conversation_title,
    revision: row.revision,
    held: looksSecret(row.body),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function sparkMemoryView(
  db: Queryable,
  workspaceId: string,
  sparkId: string,
  now = new Date(),
): Promise<SparkMemoryView> {
  const { rows } = await db.query<LineRow>(
    `SELECT l.id, l.body, l.source, l.conversation_id, c.title AS conversation_title,
       l.revision, l.created_at, l.updated_at
     FROM teammate_memory_lines l LEFT JOIN conversations c ON c.id = l.conversation_id
     WHERE l.workspace_id = $1 AND l.teammate_id = $2
     ORDER BY l.position, l.created_at, l.id`,
    [workspaceId, sparkId],
  );
  return {
    sparkId,
    lines: rows.map(toLine),
    usedChars: usedChars(rows),
    maxChars: SPARK_MEMORY_MAX_CHARS,
    maxLines: SPARK_MEMORY_MAX_LINES,
    lineMaxLength: MEMORY_LINE_MAX_LENGTH,
    suggestions: await sparkSuggestionCount(db, workspaceId, sparkId, now),
    learning: await memoryLearningEnabled(db, workspaceId),
    learned: await learnedEntries(db, workspaceId, now, sparkId),
  };
}
