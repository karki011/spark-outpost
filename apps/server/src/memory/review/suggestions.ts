import {
  MEMORY_PREVIEW_QUOTE_MAX_LENGTH,
  MEMORY_SUGGESTIONS_PENDING_MAX,
  memoryLineKey,
  memoryLineText,
  type MemoryCommandResult,
  type MemorySuggestion,
  type MemorySuggestionConflict,
} from '@spark-outpost/contracts';
import { redactText } from '../../audit/redact.ts';
import { ellipsize, oneLine } from '../../digest/text.ts';
import { withTransaction, type Db, type Queryable } from '../../persistence/db.ts';
import { lockMemoryReview } from '../../persistence/memory-review.ts';
import { classifyPreference } from '../learned/classify.ts';
import { applyMemoryCommandIn, type AppliedCommand, type CommandTarget } from '../command.ts';
import { suppress, suppressionHash } from './suppress.ts';
import { OPEN, suggestionCutoff, suggestionExpiry } from './sweep.ts';
import { opposes } from './wording.ts';

interface EvidenceRow {
  conversationId: string;
  title: string;
  messageId: string;
  text: string;
  at: string;
}

interface SuggestionRow {
  id: string;
  body: string;
  teammate_id: string | null;
  teammate_name: string | null;
  created_at: Date;
  evidence: EvidenceRow[];
}

async function savedTexts(db: Queryable, workspaceId: string): Promise<Map<string, string[]>> {
  const { rows } = await db.query<{ scope: string; text: string }>(
    `SELECT '' AS scope, text FROM about_me_lines WHERE workspace_id = $1
     UNION ALL
     SELECT teammate_id::text, body FROM teammate_memory_lines WHERE workspace_id = $1`,
    [workspaceId],
  );
  const byScope = new Map<string, string[]>();
  for (const row of rows) byScope.set(row.scope, [...(byScope.get(row.scope) ?? []), row.text]);
  return byScope;
}

function conflictOf(
  row: SuggestionRow,
  rows: readonly SuggestionRow[],
  saved: ReadonlyMap<string, string[]>,
): MemorySuggestionConflict | null {
  const lines = saved.get(row.teammate_id ?? '') ?? [];
  if (lines.some((line) => opposes(line, row.body))) return 'saved';
  const others = rows.filter(
    (other) => other.id !== row.id && other.teammate_id === row.teammate_id,
  );
  return others.some((other) => opposes(other.body, row.body)) ? 'suggestion' : null;
}

export async function openMemorySuggestions(
  db: Queryable,
  workspaceId: string,
  now: Date,
): Promise<MemorySuggestion[]> {
  const { rows } = await db.query<SuggestionRow>(
    `SELECT s.id, s.body, s.teammate_id, t.name AS teammate_name, s.created_at, v.evidence
     FROM memory_suggestions s
     LEFT JOIN teammates t ON t.id = s.teammate_id
     JOIN LATERAL (
       SELECT count(*) AS pointers, jsonb_agg(jsonb_build_object(
           'conversationId', c.id, 'title', c.title, 'messageId', m.id, 'text', m.content,
           'at', m.created_at) ORDER BY m.created_at DESC) AS evidence
       FROM memory_suggestion_evidence e
       JOIN messages m ON m.id = e.message_id
       JOIN conversations c ON c.id = m.conversation_id
       WHERE e.suggestion_id = s.id
     ) v ON v.pointers > 0
     WHERE ${OPEN}
     ORDER BY v.pointers DESC, s.created_at, s.id LIMIT $3`,
    [workspaceId, suggestionCutoff(now), MEMORY_SUGGESTIONS_PENDING_MAX],
  );
  const saved = await savedTexts(db, workspaceId);
  return rows.map((row) => ({
    id: row.id,
    target:
      row.teammate_id && row.teammate_name
        ? { kind: 'spark', sparkId: row.teammate_id, name: row.teammate_name }
        : { kind: 'about_me' },
    text: row.body,
    createdAt: row.created_at.toISOString(),
    expiresAt: suggestionExpiry(row.created_at).toISOString(),
    conflict: conflictOf(row, rows, saved),
    evidence: row.evidence.map((evidence) => ({
      conversationId: evidence.conversationId,
      title: evidence.title,
      messageId: evidence.messageId,
      quote: ellipsize(oneLine(redactText(evidence.text)), MEMORY_PREVIEW_QUOTE_MAX_LENGTH),
      at: new Date(evidence.at).toISOString(),
    })),
  }));
}

interface OpenRow {
  id: string;
  body: string;
  body_key: string;
  teammate_id: string | null;
}

async function openSuggestion(
  db: Queryable,
  workspaceId: string,
  id: string,
  now: Date,
): Promise<OpenRow | null> {
  const { rows } = await db.query<OpenRow>(
    `SELECT s.id, s.body, s.body_key, s.teammate_id FROM memory_suggestions s
     WHERE ${OPEN} AND s.id = $3`,
    [workspaceId, suggestionCutoff(now), id],
  );
  return rows[0] ?? null;
}

async function decide(
  db: Queryable,
  suggestion: OpenRow,
  status: 'accepted' | 'dismissed',
  now: Date,
  saved: { operationId: string; keyHash: string } | null = null,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE memory_suggestions SET status = $2, decided_at = $3, operation_id = $4,
       saved_key_hash = $5
     WHERE id = $1 AND status = 'open'`,
    [suggestion.id, status, now, saved?.operationId ?? null, saved?.keyHash ?? null],
  );
  return rowCount === 1;
}

export interface AcceptInput {
  operationId: string;
  text?: string | undefined;
}

const SETTLED: ReadonlySet<MemoryCommandResult['outcome']> = new Set(['added', 'duplicate']);

async function acceptedBy(
  db: Queryable,
  workspaceId: string,
  id: string,
  operationId: string,
): Promise<OpenRow | null> {
  const { rows } = await db.query<OpenRow>(
    `SELECT id, body, body_key, teammate_id FROM memory_suggestions
     WHERE workspace_id = $1 AND id = $2 AND status = 'accepted' AND operation_id = $3`,
    [workspaceId, id, operationId],
  );
  return rows[0] ?? null;
}

function commandFor(suggestion: OpenRow, input: AcceptInput): AppliedCommand {
  const target: CommandTarget = suggestion.teammate_id
    ? { kind: 'spark', sparkId: suggestion.teammate_id, expectedName: null }
    : { kind: 'about_me' };
  return {
    operationId: input.operationId,
    target,
    text: input.text ?? suggestion.body,
    origin: { conversationId: null },
  };
}

export function acceptSuggestion(
  db: Db,
  workspaceId: string,
  id: string,
  input: AcceptInput,
  now: Date,
): Promise<MemoryCommandResult | null> {
  return withTransaction(db, async (client) => {
    await lockMemoryReview(client, workspaceId);
    const repeated = await acceptedBy(client, workspaceId, id, input.operationId);
    if (repeated) return applyMemoryCommandIn(client, workspaceId, commandFor(repeated, input));
    const suggestion = await openSuggestion(client, workspaceId, id, now);
    if (!suggestion) return null;
    const command = commandFor(suggestion, input);
    const result = await applyMemoryCommandIn(client, workspaceId, command);
    if (!SETTLED.has(result.outcome)) return result;
    const savedKey = memoryLineKey(memoryLineText(command.text));
    const hashOf = (key: string) => suppressionHash(workspaceId, suggestion.teammate_id, key);
    const saved = { operationId: input.operationId, keyHash: hashOf(savedKey) };
    await decide(client, suggestion, 'accepted', now, saved);
    if (savedKey !== suggestion.body_key) {
      const original = hashOf(suggestion.body_key);
      await suppress(client, workspaceId, suggestion.teammate_id, original, 'edited');
    }
    return result;
  });
}

export async function dismissSuggestion(
  db: Db,
  workspaceId: string,
  id: string,
  now: Date,
): Promise<boolean> {
  return withTransaction(db, async (client) => {
    await lockMemoryReview(client, workspaceId);
    const suggestion = await openSuggestion(client, workspaceId, id, now);
    if (!suggestion || !(await decide(client, suggestion, 'dismissed', now))) return false;
    const hash = suppressionHash(workspaceId, suggestion.teammate_id, suggestion.body_key);
    await suppress(client, workspaceId, suggestion.teammate_id, hash, 'dismissed');
    // Discard pending evidence so dismissed requests cannot count toward promotion.
    const preference = classifyPreference(suggestion.body);
    if (preference) {
      await client.query(
        `DELETE FROM memory_learned WHERE workspace_id = $1 AND teammate_id IS NOT DISTINCT FROM $2
           AND category = $3 AND value = $4 AND status = 'candidate'`,
        [workspaceId, suggestion.teammate_id, preference.category, preference.value],
      );
    }
    return true;
  });
}
