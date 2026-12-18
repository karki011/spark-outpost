import { z } from 'zod';
import type { Queryable } from '../persistence/db.ts';
import { connectionFor, type GitHubDeps } from '../ship/github/access.ts';
import { repoPath } from '../ship/github/connection.ts';
import { repoSlug, type RemoteRepo } from '../ship/remote.ts';
import { folderRepo, type FolderRepo } from './folder-remote.ts';
import { listProjects } from './projects.ts';

const UNKNOWN_RECHECK_MS = 60 * 60_000;
const KNOWN_RECHECK_MS = 24 * 60 * 60_000;

export interface LinkedRepo {
  projectId: string;
  rootPath: string;
  displayPath: string;
  host: string;
  slug: string;
  remoteKey: string;
  repoId: number | null;
  missing: boolean;
  lastUsedAt: string;
}

export interface RepoWanted {
  host?: string | null;
  slug: string;
  repoId?: number | null;
}

export interface RepoMatch {
  linked: LinkedRepo;
  clones: number;
}

export const repoKey = (host: string, slug: string) => `${host}/${slug}`.toLowerCase();

export const linkedRemote = (linked: LinkedRepo): RemoteRepo => {
  const [owner = '', name = ''] = linked.slug.split('/');
  return { host: linked.host, owner, name };
};

const slugOfKey = (key: string) => key.slice(key.indexOf('/') + 1);

function sameRepo(linked: LinkedRepo, wanted: RepoWanted): boolean {
  const host = wanted.host?.toLowerCase() ?? null;
  if (host !== null && host !== linked.host.toLowerCase()) return false;
  if (wanted.repoId != null && linked.repoId !== null) return linked.repoId === wanted.repoId;
  const slug = wanted.slug.toLowerCase();
  return linked.slug.toLowerCase() === slug || slugOfKey(linked.remoteKey) === slug;
}

function preferred(a: LinkedRepo, b: LinkedRepo): number {
  if (a.missing !== b.missing) return a.missing ? 1 : -1;
  const used = b.lastUsedAt.localeCompare(a.lastUsedAt);
  return used !== 0 ? used : a.projectId.localeCompare(b.projectId);
}

export function matchRepo(repos: readonly LinkedRepo[], wanted: RepoWanted): RepoMatch | null {
  const named = repos.filter((linked) => sameRepo(linked, wanted));
  const exact = named.filter((linked) => wanted.repoId != null && linked.repoId === wanted.repoId);
  const found = (exact.length > 0 ? exact : named).toSorted(preferred);
  const hosts = new Set(found.map((linked) => linked.host.toLowerCase()));
  if (hosts.size > 1) return null;
  return found[0] ? { linked: found[0], clones: found.length } : null;
}

export function distinctRepos(repos: readonly LinkedRepo[]): LinkedRepo[] {
  const chosen = new Map<string, LinkedRepo>();
  for (const linked of repos.toSorted(preferred)) {
    const key = repoKey(linked.host, linked.slug);
    if (!chosen.has(key)) chosen.set(key, linked);
  }
  return [...chosen.values()];
}

async function recordFolder(db: Queryable, projectId: string, found: FolderRepo): Promise<void> {
  if (found.kind === 'none') {
    await db.query(
      `UPDATE projects SET repo_host = NULL, repo = NULL, repo_key = NULL, repo_remote_key = NULL,
         repo_id = NULL, repo_checked_at = NULL
       WHERE id = $1 AND repo_host IS NOT NULL`,
      [projectId],
    );
    return;
  }
  if (found.kind !== 'repo') return;
  const slug = repoSlug(found.repo);
  const key = repoKey(found.repo.host, slug);
  await db.query(
    `UPDATE projects SET repo_host = $2, repo = $3, repo_key = $4, repo_remote_key = $4,
       repo_id = NULL, repo_checked_at = NULL
     WHERE id = $1 AND repo_remote_key IS DISTINCT FROM $4`,
    [projectId, found.repo.host, slug, key],
  );
}

interface IdentityRow {
  id: string;
  repo_host: string | null;
  repo: string | null;
  repo_remote_key: string | null;
  repo_id: string | null;
  repo_checked_at: Date | null;
}

async function identityRows(db: Queryable, workspaceId: string): Promise<IdentityRow[]> {
  const { rows } = await db.query<IdentityRow>(
    `SELECT id, repo_host, repo, repo_remote_key, repo_id, repo_checked_at
     FROM projects WHERE workspace_id = $1`,
    [workspaceId],
  );
  return rows;
}

async function identityRow(db: Queryable, id: string): Promise<IdentityRow | undefined> {
  const { rows } = await db.query<IdentityRow>(
    `SELECT id, repo_host, repo, repo_remote_key, repo_id, repo_checked_at
     FROM projects WHERE id = $1`,
    [id],
  );
  return rows[0];
}

function lookupDue(row: IdentityRow, now: number): boolean {
  if (!row.repo_host) return false;
  if (!row.repo_checked_at) return true;
  const age = now - row.repo_checked_at.getTime();
  return age >= (row.repo_id === null ? UNKNOWN_RECHECK_MS : KNOWN_RECHECK_MS);
}

const repoSchema = z.object({
  id: z.number().int().positive(),
  full_name: z.string().regex(/^[A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,100}$/),
});

async function askGitHub(github: GitHubDeps, row: IdentityRow) {
  const [owner = '', name = ''] = (row.repo ?? '').split('/');
  const repo = { host: row.repo_host!, owner, name };
  const connection = await connectionFor(github, repo).catch(() => null);
  if (!connection) return null;
  const path = row.repo_id ? `/repositories/${row.repo_id}` : repoPath(repo);
  return connection.get(path, repoSchema, 'reading the repository').catch(() => null);
}

async function lookUpId(db: Queryable, github: GitHubDeps, row: IdentityRow): Promise<void> {
  const found = await askGitHub(github, row);
  if (!found) {
    await db.query(
      `UPDATE projects SET repo_checked_at = now()
       WHERE id = $1 AND repo_remote_key = $2`,
      [row.id, row.repo_remote_key],
    );
    return;
  }
  await db.query(
    `UPDATE projects SET repo_id = $3, repo = $4, repo_key = lower(repo_host || '/' || $4),
       repo_checked_at = now()
     WHERE id = $1 AND repo_remote_key = $2`,
    [row.id, row.repo_remote_key, found.id, found.full_name],
  );
}

const LOOKUPS_AT_ONCE = 4;
const lookups = new Map<string, Promise<void>>();

async function lookUpIfStillDue(db: Queryable, github: GitHubDeps, id: string, now: number) {
  const row = await identityRow(db, id);
  if (row && lookupDue(row, now)) await lookUpId(db, github, row);
}

async function lookUpQuietly(
  db: Queryable,
  github: GitHubDeps,
  id: string,
  now: number,
): Promise<void> {
  await lookUpIfStillDue(db, github, id, now).catch((error: unknown) => {
    console.error('Could not look up a linked project’s repository', error);
  });
}

const queued: Array<() => Promise<void>> = [];
let running = 0;

function runQueued(): void {
  while (running < LOOKUPS_AT_ONCE && queued.length > 0) {
    const next = queued.shift()!;
    running += 1;
    void next().finally(() => {
      running -= 1;
      runQueued();
    });
  }
}

function startLookups(db: Queryable, github: GitHubDeps, due: IdentityRow[], now: number): void {
  for (const row of due) {
    if (lookups.has(row.id)) continue;
    const done = new Promise<void>((resolve) => {
      queued.push(() => lookUpQuietly(db, github, row.id, now).finally(resolve));
    }).finally(() => lookups.delete(row.id));
    lookups.set(row.id, done);
  }
  runQueued();
}

export async function repoLookupsSettled(): Promise<void> {
  await Promise.allSettled([...lookups.values()]);
}

export interface RepoIdentityDeps {
  db: Queryable;
  workspaceId: string;
  github?: GitHubDeps | null;
  now?: () => number;
}

export async function refreshProjectRepo(
  deps: RepoIdentityDeps,
  project: { id: string; rootPath: string },
): Promise<void> {
  await recordFolder(deps.db, project.id, await folderRepo(project.rootPath));
  if (!deps.github) return;
  const row = (await identityRows(deps.db, deps.workspaceId)).find(
    (entry) => entry.id === project.id,
  );
  if (row?.repo_host) await lookUpId(deps.db, deps.github, row);
}

const FOLDERS_AT_ONCE = 4;

export async function linkedRepos(deps: RepoIdentityDeps): Promise<LinkedRepo[]> {
  const projects = await listProjects(deps.db, deps.workspaceId);
  const missing = new Set<string>();
  for (let start = 0; start < projects.length; start += FOLDERS_AT_ONCE) {
    await Promise.all(
      projects.slice(start, start + FOLDERS_AT_ONCE).map(async (project) => {
        const found = await folderRepo(project.rootPath);
        if (found.kind === 'missing') missing.add(project.id);
        await recordFolder(deps.db, project.id, found);
      }),
    );
  }
  const rows = await identityRows(deps.db, deps.workspaceId);
  const now = deps.now?.() ?? Date.now();
  if (deps.github) {
    startLookups(
      deps.db,
      deps.github,
      rows.filter((row) => lookupDue(row, now)),
      now,
    );
  }
  const byId = new Map(rows.map((row) => [row.id, row]));
  return projects.flatMap((project) => {
    const row = byId.get(project.id);
    if (!row?.repo_host || !row.repo || !row.repo_remote_key) return [];
    return [
      {
        projectId: project.id,
        rootPath: project.rootPath,
        displayPath: project.displayPath,
        host: row.repo_host,
        slug: row.repo,
        remoteKey: row.repo_remote_key,
        repoId: row.repo_id === null ? null : Number(row.repo_id),
        missing: missing.has(project.id),
        lastUsedAt: project.lastUsedAt ?? project.createdAt,
      },
    ];
  });
}

export interface SeenRepo {
  host: string;
  slug: string;
  repoId: number;
}

export async function noteRepoNames(
  db: Queryable,
  workspaceId: string,
  seen: readonly SeenRepo[],
): Promise<void> {
  for (const repo of seen) {
    await db.query(
      `UPDATE projects SET repo = $4, repo_key = lower(repo_host || '/' || $4)
       WHERE workspace_id = $1 AND repo_id = $2 AND lower(repo_host) = lower($3) AND repo <> $4`,
      [workspaceId, repo.repoId, repo.host, repo.slug],
    );
  }
}

export function sameRemote(linked: LinkedRepo, repo: RemoteRepo): boolean {
  return sameRepo(linked, { host: repo.host, slug: repoSlug(repo) });
}
