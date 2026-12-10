import type { Queryable } from '../persistence/db.ts';
import { DEFAULT_GITHUB_HOST } from '../ship/github/access.ts';
import { folderRepo } from '../projects/folder-remote.ts';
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

const PATH_SHOWN = 400;

const shortPath = (path: string) =>
  path.length > PATH_SHOWN ? `…${path.slice(-PATH_SHOWN)}` : path;

export function missingNote(path: string): string {
  return `Linked at ${shortPath(path)} · folder missing, so the review had no checkout. Locate the folder from the pull request.`;
}

export function folderNote(match: RepoMatch | null, place: PullPlace): string | null {
  if (!match) return NOT_LINKED_NOTE;
  if (place.kind === 'missing') return missingNote(place.path);
  if (place.kind === 'checkout' && match.clones > 1) {
    return `Checked out from ${shortPath(match.linked.displayPath)}, one of ${match.clones} linked folders of this repository.`;
  }
  return null;
}

async function pullHost(db: Queryable, workflowRunId: string): Promise<string> {
  const { rows } = await db.query<{ pull_host: string | null }>(
    'SELECT pull_host FROM github_reviews WHERE workflow_run_id = $1',
    [workflowRunId],
  );
  return rows[0]?.pull_host ?? DEFAULT_GITHUB_HOST;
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
  const found = await folderRepo(match.linked.rootPath);
  return placeRunPull({
    db: ask.db,
    workspaceId: ask.workspaceId,
    workflowRunId: ask.workflowRunId,
    pullId: ask.pullId,
    roots: [],
    linkedRoot: match.linked.rootPath,
    ...(found.kind === 'repo' ? { remote: found.remote } : {}),
    always: true,
    head: ask.head,
  });
}

export async function placeReview(ask: ReviewPlaceAsk): Promise<PullPlace> {
  const pull = parsePullId(ask.pullId);
  if (!pull) return { kind: 'none' };
  const linked = await linkedRepos({ db: ask.db, workspaceId: ask.workspaceId }).catch(() => []);
  const host = await pullHost(ask.db, ask.workflowRunId);
  const match = matchRepo(linked, { host, slug: `${pull.owner}/${pull.repo}` });
  const place = await placeMatched(ask, pull, match);
  await recordNote(ask.db, ask.workflowRunId, folderNote(match, place));
  return place.kind === 'checkout' || place.kind === 'missing' ? place : { kind: 'none' };
}
