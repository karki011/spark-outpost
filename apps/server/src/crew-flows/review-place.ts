import type { Queryable } from '../persistence/db.ts';
import { linkedRepos, matchRepo, type RepoMatch } from '../projects/repo-identity.ts';
import { parsePullId, placeRunPull, type PullPlace, type PullRef } from './pr-checkout.ts';

export interface ReviewPlaceAsk {
  db: Queryable;
  workspaceId: string;
  workflowRunId: string;
  pullId: string | null;
  head: string;
}

export const NOT_LINKED_NOTE =
  'This repository isn’t linked to a project folder, so the review had no checkout. Clone and link it from the pull request to review with the whole repository.';

export function missingNote(path: string): string {
  return `Linked at ${path} · folder missing, so the review had no checkout. Locate the folder from the pull request.`;
}

export function folderNote(match: RepoMatch | null, place: PullPlace): string | null {
  if (!match) return NOT_LINKED_NOTE;
  if (place.kind === 'missing') return missingNote(place.path);
  if (place.kind === 'checkout' && match.clones > 1) {
    return `Checked out from ${match.linked.displayPath}, one of ${match.clones} linked folders of this repository.`;
  }
  return null;
}

async function recordNote(db: Queryable, workflowRunId: string, note: string | null) {
  await db.query('UPDATE github_reviews SET folder_note = $2 WHERE workflow_run_id = $1', [
    workflowRunId,
    note,
  ]);
}

async function placeMatched(
  ask: ReviewPlaceAsk,
  pull: PullRef,
  match: RepoMatch | null,
): Promise<PullPlace> {
  if (!match) return { kind: 'none' };
  if (match.linked.missing) return { kind: 'missing', pull, path: match.linked.displayPath };
  return placeRunPull({
    db: ask.db,
    workspaceId: ask.workspaceId,
    workflowRunId: ask.workflowRunId,
    pullId: ask.pullId,
    roots: [],
    linkedRoot: match.linked.rootPath,
    always: true,
    head: ask.head,
  });
}

export async function placeReview(ask: ReviewPlaceAsk): Promise<PullPlace> {
  const pull = parsePullId(ask.pullId);
  if (!pull) return { kind: 'none' };
  const linked = await linkedRepos({ db: ask.db, workspaceId: ask.workspaceId }).catch(() => []);
  const match = matchRepo(linked, { slug: `${pull.owner}/${pull.repo}` });
  const place = await placeMatched(ask, pull, match);
  await recordNote(ask.db, ask.workflowRunId, folderNote(match, place));
  return place.kind === 'checkout' || place.kind === 'missing' ? place : { kind: 'none' };
}
