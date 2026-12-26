import {
  MEMORY_SUGGESTED_WAITING_MAX,
  campSectionFor,
  memoryLineKey,
  memoryLineProblem,
  memoryLineText,
} from '@spark-outpost/contracts';
import { withTransaction, type Db, type Queryable } from '../../persistence/db.ts';
import { newId } from '../../persistence/ids.ts';
import { lockMemoryReview } from '../../persistence/memory-review.ts';
import { chatReadOutside } from '../../persistence/observations.ts';
import { loosensSafety } from '../../suggestions/loosens.ts';
import { onlyCampOf } from '../camp/lines.ts';
import { looksSecret } from '../line-text.ts';
import { suggestionCutoff } from '../review/sweep.ts';
import { retireOldSuggested, scopeHash, WAITING, type SuggestedScope } from './store.ts';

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
  | 'outside';

export interface SuggestInput {
  about: 'camp' | 'me';
  text: string;
  conversationId: string;
}

export interface Suggested {
  outcome: SuggestOutcome;
  campName: string | null;
}

function wordingProblem(text: string): SuggestOutcome | null {
  if (memoryLineProblem(text)) return 'invalid';
  if (looksSecret(text) || looksSecret(memoryLineText(text))) return 'secret';
  return loosensSafety(text) ? 'unsafe' : null;
}

async function savedAlready(
  db: Queryable,
  workspaceId: string,
  scope: SuggestedScope,
  key: string,
): Promise<boolean> {
  if (scope.kind === 'camp') {
    const { rows } = await db.query(
      'SELECT 1 FROM camp_memory_lines WHERE project_id = $1 AND body_key = $2',
      [scope.campId, key],
    );
    return rows.length > 0;
  }
  const { rows } = await db.query<{ text: string }>(
    'SELECT text FROM about_me_lines WHERE workspace_id = $1',
    [workspaceId],
  );
  return rows.some((row) => memoryLineKey(row.text) === key);
}

async function declinedBefore(
  db: Queryable,
  workspaceId: string,
  scope: SuggestedScope,
  key: string,
  now: Date,
): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM memory_suppressions
     WHERE workspace_id = $1 AND teammate_id IS NULL AND key_hash = $2
       AND (until IS NULL OR until >= $3)
     UNION ALL
     SELECT 1 FROM about_me_forgotten WHERE $4::boolean AND workspace_id = $1 AND text_key = $5`,
    [workspaceId, scopeHash(workspaceId, scope, key), now, scope.kind === 'about_me', key],
  );
  return rows.length > 0;
}

async function waitingIn(
  db: Queryable,
  workspaceId: string,
  scope: SuggestedScope,
  now: Date,
): Promise<string[]> {
  const { rows } = await db.query<{ body_key: string }>(
    `SELECT s.body_key FROM memory_suggestions s
     WHERE ${WAITING} AND s.project_id IS NOT DISTINCT FROM $3`,
    [workspaceId, suggestionCutoff(now), scope.kind === 'camp' ? scope.campId : null],
  );
  return rows.map((row) => row.body_key);
}

export function suggestLine(
  db: Db,
  workspaceId: string,
  input: SuggestInput,
  now: Date,
): Promise<Suggested> {
  return withTransaction(db, async (client) => {
    const problem = wordingProblem(input.text);
    if (problem) return { outcome: problem, campName: null };
    await lockMemoryReview(client, workspaceId);
    const camp = await onlyCampOf(client, workspaceId, input.conversationId);
    if (!camp) return { outcome: 'no_camp', campName: null };
    const forCamp = input.about === 'camp';
    const answer = (outcome: SuggestOutcome) => ({ outcome, campName: forCamp ? camp.name : null });
    const readOutside = await chatReadOutside(client, input.conversationId);
    if (!forCamp && readOutside) return answer('outside');
    const scope: SuggestedScope = forCamp
      ? { kind: 'camp', campId: camp.id }
      : { kind: 'about_me' };
    const body = memoryLineText(input.text);
    const key = memoryLineKey(body);
    if (await savedAlready(client, workspaceId, scope, key)) return answer('saved');
    if (await declinedBefore(client, workspaceId, scope, key, now)) return answer('declined');
    await retireOldSuggested(client, workspaceId, now);
    const waiting = await waitingIn(client, workspaceId, scope, now);
    if (waiting.includes(key)) return answer('waiting');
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
        key,
        now,
      ],
    );
    return answer('suggested');
  });
}
