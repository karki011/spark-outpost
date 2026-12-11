import { z } from 'zod';
import type { ThreadPiece } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import {
  claimSuggestion,
  getSuggestion,
  markSuggestionStarted,
  releaseSuggestion,
  suggestionsById,
} from '../persistence/thread-suggestions.ts';
import { quoted } from './plan.ts';
import { startThreads, type StartDeps, type StartRequest, type ThreadsStarted } from './start.ts';

export const SUGGESTION_NOT_HERE = 'That suggestion was not sent to this chat.';
export const SUGGESTION_TWICE = 'Each suggestion can start one thread.';
export const SUGGESTION_BUSY = 'It is being started.';

export class SuggestionError extends Error {}

export function suggestionAlreadyStarted(title: string): string {
  return `${quoted(title)} was already started from its suggestion.`;
}

export async function suggestionThreadIds(
  db: Queryable,
  parentId: string,
  pieces: readonly Pick<ThreadPiece, 'suggestion'>[],
): Promise<Map<string, string>> {
  const ids = pieces.flatMap((piece) => (piece.suggestion ? [piece.suggestion] : []));
  if (new Set(ids).size !== ids.length) throw new SuggestionError(SUGGESTION_TWICE);
  if (!ids.every((id) => z.uuid().safeParse(id).success)) {
    throw new SuggestionError(SUGGESTION_NOT_HERE);
  }
  const found = new Map((await suggestionsById(db, ids)).map((row) => [row.id, row]));
  const threads = new Map<string, string>();
  for (const id of ids) {
    const row = found.get(id);
    if (!row || row.campConversationId !== parentId) throw new SuggestionError(SUGGESTION_NOT_HERE);
    if (row.startedAt) throw new SuggestionError(suggestionAlreadyStarted(row.title));
    threads.set(id, row.conversationId);
  }
  return threads;
}

interface Claims {
  claimed: Map<string, string>;
  refused: { title: string; reason: string }[];
}

async function claimAll(db: Queryable, request: StartRequest): Promise<Claims> {
  const claims: Claims = { claimed: new Map(), refused: [] };
  for (const piece of request.action.pieces) {
    if (!piece.suggestion) continue;
    if (await claimSuggestion(db, piece.suggestion)) {
      claims.claimed.set(piece.conversationId, piece.suggestion);
      continue;
    }
    const row = await getSuggestion(db, piece.suggestion);
    const reason = row?.startedAt ? suggestionAlreadyStarted(row.title) : SUGGESTION_BUSY;
    claims.refused.push({ title: piece.title, reason });
  }
  return claims;
}

async function releaseAll(db: Queryable, claims: Claims): Promise<void> {
  for (const id of claims.claimed.values()) await releaseSuggestion(db, id).catch(() => undefined);
}

export async function startThreadsWithSuggestions(
  deps: StartDeps,
  request: StartRequest,
): Promise<ThreadsStarted> {
  const claims = await claimAll(deps.db, request);
  const refusedTitles = new Set(claims.refused.map((refusal) => refusal.title));
  const pieces = request.action.pieces.filter((piece) => !refusedTitles.has(piece.title));
  if (pieces.length === 0) return { threads: [], notStarted: claims.refused };
  let started: ThreadsStarted;
  try {
    started = await startThreads(deps, { ...request, action: { ...request.action, pieces } });
  } catch (error) {
    await releaseAll(deps.db, claims);
    throw error;
  }
  const by = request.startedBy;
  for (const [conversationId, suggestionId] of claims.claimed) {
    const made = started.threads.some((thread) => thread.id === conversationId);
    if (made) await markSuggestionStarted(deps.db, suggestionId, by);
    else await releaseSuggestion(deps.db, suggestionId);
  }
  return { ...started, notStarted: [...claims.refused, ...started.notStarted] };
}
