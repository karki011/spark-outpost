import {
  MEMORY_SUGGESTED_WAITING_MAX,
  campSectionFor,
  memoryLineKey,
  memoryLineText,
  memorySameWordsKey,
} from '@spark-outpost/contracts';
import { withTransaction, type Db } from '../../persistence/db.ts';
import { newId } from '../../persistence/ids.ts';
import { lockMemoryReview } from '../../persistence/memory-review.ts';
import { chatReads } from '../../persistence/observations.ts';
import { onlyCampOf } from '../camp/lines.ts';
import {
  retireOldSuggested,
  retireSavedSuggested,
  standingOf,
  waitingSuggested,
  type SuggestedScope,
} from './store.ts';
import { wordingProblem } from './wording.ts';

export type SuggestOutcome =
  | 'suggested'
  | 'waiting'
  | 'saved'
  | 'declined'
  | 'full'
  | 'invalid'
  | 'secret'
  | 'unsafe'
  | 'no_camp'
  | 'outside'
  | 'unseen';

export interface SuggestInput {
  about: 'camp' | 'me';
  text: string;
  conversationId: string;
}

export interface Suggested {
  outcome: SuggestOutcome;
  campName: string | null;
}

export function suggestLine(
  db: Db,
  workspaceId: string,
  input: SuggestInput,
  now: Date,
): Promise<Suggested> {
  return withTransaction(db, async (client) => {
    const body = memoryLineText(input.text).normalize('NFC').trim();
    const problem = wordingProblem(input.text) ?? wordingProblem(body);
    if (problem) return { outcome: problem, campName: null };
    await lockMemoryReview(client, workspaceId);
    const camp = await onlyCampOf(client, workspaceId, input.conversationId);
    if (!camp) return { outcome: 'no_camp', campName: null };
    const forCamp = input.about === 'camp';
    const answer = (outcome: SuggestOutcome) => ({ outcome, campName: forCamp ? camp.name : null });
    const reads = await chatReads(client, input.conversationId);
    if (!forCamp && reads !== 'none') return answer(reads);
    const readOutside = reads === 'outside';
    const scope: SuggestedScope = forCamp
      ? { kind: 'camp', campId: camp.id }
      : { kind: 'about_me' };
    const standing = await standingOf(client, workspaceId, scope, body, now);
    if (standing.saved) return answer('saved');
    if (standing.declined) return answer('declined');
    await retireOldSuggested(client, workspaceId, now);
    await retireSavedSuggested(client, workspaceId);
    const waiting = await waitingSuggested(client, workspaceId, now, scope);
    const words = memorySameWordsKey(body);
    if (waiting.some((row) => memorySameWordsKey(row.body) === words)) return answer('waiting');
    if (waiting.length >= MEMORY_SUGGESTED_WAITING_MAX) return answer('full');
    await client.query(
      `INSERT INTO memory_suggestions (id, workspace_id, target_kind, origin, project_id, section,
         conversation_id, read_outside, body, body_key, created_at)
       VALUES ($1, $2, $3, 'agent', $4, $5, $6, $7, $8, $9, $10)`,
      [
        newId(),
        workspaceId,
        forCamp ? 'camp' : 'about_me',
        forCamp ? camp.id : null,
        forCamp ? campSectionFor(body) : null,
        input.conversationId,
        readOutside,
        body,
        memoryLineKey(body),
        now,
      ],
    );
    return answer('suggested');
  });
}
