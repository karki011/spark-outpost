import {
  PHRASE_MAX_LENGTH,
  PHRASES_LIMIT,
  pastedSecretKinds,
  type Phrase,
} from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';

const PHRASE_MIN_LENGTH = 8;
const MESSAGES_READ = 1_000;
const TYPED_SOURCES = ['ui', 'voice'];

function usable(line: string): boolean {
  return (
    line.length >= PHRASE_MIN_LENGTH &&
    line.length <= PHRASE_MAX_LENGTH &&
    !line.includes('[redacted:') &&
    pastedSecretKinds(line).length === 0
  );
}

export function phrasesFrom(newestFirst: readonly string[]): Phrase[] {
  const counts = new Map<string, number>();
  for (const content of newestFirst) {
    const lines = new Set(content.split('\n').map((line) => line.trim()));
    for (const line of lines) {
      if (usable(line)) counts.set(line, (counts.get(line) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([text, count], order) => ({ text, count, order }))
    .sort((a, b) => b.count - a.count || a.order - b.order)
    .slice(0, PHRASES_LIMIT)
    .map(({ text, count }) => ({ text, count }));
}

export async function typedPhrases(
  db: Db,
  workspaceId: string,
  conversationId: string,
  projectIds: readonly string[],
): Promise<Phrase[]> {
  const { rows } = await db.query<{ content: string }>(
    `WITH scope AS (
       SELECT c.id FROM conversations c
       WHERE c.workspace_id = $1 AND (
         c.id = $2 OR c.id IN (
           SELECT linked.conversation_id FROM conversation_projects linked
           WHERE linked.project_id = ANY($5::uuid[]) OR linked.project_id IN (
             SELECT mine.project_id FROM conversation_projects mine
             WHERE mine.conversation_id = $2)))
     )
     SELECT m.content FROM messages m
     JOIN runs r ON r.user_message_id = m.id
     WHERE m.role = 'user' AND m.conversation_id IN (SELECT id FROM scope)
       AND r.source = ANY($3::text[])
     ORDER BY m.created_at DESC
     LIMIT $4`,
    [workspaceId, conversationId, TYPED_SOURCES, MESSAGES_READ, projectIds],
  );
  return phrasesFrom(rows.map((row) => row.content));
}
