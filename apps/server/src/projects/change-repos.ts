import type { ChangeRepo } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import type { RootSnapshot } from '../persistence/run-snapshots.ts';
import { getTaskDetail } from '../persistence/task-views.ts';
import type { SetEntry } from './change-sets.ts';
import { netTotals, type EntryContents } from './change-totals.ts';
import { currentBranch } from './git.ts';

export interface LinkedRepo {
  id: string;
  name: string;
  root: string;
}

export interface RepoFacts extends LinkedRepo {
  branch: string | null;
}

export interface RepoTag {
  repo?: string;
  order: number;
}

export async function linkedRepos(db: Queryable, conversationId: string): Promise<LinkedRepo[]> {
  const { rows } = await db.query<LinkedRepo>(
    `SELECT p.id, p.name, COALESCE(cw.path, p.root_path) AS root
     FROM conversation_projects cp
     JOIN projects p ON p.id = cp.project_id
     LEFT JOIN chat_worktrees cw ON cw.conversation_id = cp.conversation_id
      AND cw.project_id = cp.project_id AND cw.removed_at IS NULL AND NOT cw.in_place
     WHERE cp.conversation_id = $1 ORDER BY cp.position, cp.created_at`,
    [conversationId],
  );
  return rows;
}

export async function taskRepoFacts(db: Queryable, taskId: string): Promise<RepoFacts[]> {
  const task = await getTaskDetail(db, taskId);
  if (!task) return [];
  const linked = await linkedRepos(db, task.conversationId);
  return Promise.all(
    linked.map(async (repo) => ({ ...repo, branch: await currentBranch(repo.root) })),
  );
}

type TaggedRoot = Pick<RootSnapshot, 'position' | 'projectId' | 'root'>;

function linkedRepoOf(snapshot: TaggedRoot, linked: readonly LinkedRepo[]): string | undefined {
  return (
    snapshot.projectId ??
    linked.find((each) => each.root === snapshot.root)?.id ??
    (snapshot.position === 0 ? linked[0]?.id : undefined)
  );
}

export function strayRoots(
  snapshots: readonly TaggedRoot[],
  linked: readonly LinkedRepo[],
): string[] {
  const roots = snapshots
    .filter((snapshot) => linkedRepoOf(snapshot, linked) === undefined)
    .map((snapshot) => snapshot.root);
  return [...new Set(roots)].sort();
}

export function repoTag(
  snapshot: TaggedRoot,
  linked: readonly LinkedRepo[],
  strays: readonly string[] = [],
): RepoTag {
  const repo = linkedRepoOf(snapshot, linked);
  const index = repo ? linked.findIndex((each) => each.id === repo) : -1;
  if (index >= 0) return { repo: repo!, order: index };
  const stray = strays.indexOf(snapshot.root);
  const order = linked.length + (stray >= 0 ? stray : strays.length);
  return repo ? { repo, order } : { order };
}

export interface RepoSummary {
  repos?: ChangeRepo[];
  quietRepos?: string[];
}

export async function repoSummary(
  entries: readonly SetEntry[],
  repos: readonly RepoFacts[],
  contents: EntryContents,
): Promise<RepoSummary> {
  if (repos.length < 2) return {};
  const changed: ChangeRepo[] = [];
  const quiet: string[] = [];
  for (const repo of repos) {
    const own = entries.filter((entry) => entry.repo === repo.id);
    const totals = await netTotals(own, contents);
    if (totals.files === 0) quiet.push(repo.name);
    else changed.push({ id: repo.id, name: repo.name, branch: repo.branch, ...totals });
  }
  return { repos: changed, quietRepos: quiet };
}
