import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { placeChat } from '../src/orchestration/chat-place.ts';
import { locateProject } from '../src/projects/locate-project.ts';
import { linkedRepos } from '../src/projects/repo-identity.ts';
import { loadRunInput } from '../src/workflow/run-input.ts';
import { doRun, linkedConversation, sendDo } from './approval-support.ts';
import { REMOTE_URL } from './ship-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let folder: string;

beforeEach(async () => {
  t = await createTestDb({ workPlace: 'worktree' });
  folder = await realpath(await mkdtemp(join(tmpdir(), 'spark-locate-worktrees-')));
});

afterEach(async () => {
  await t.cleanup();
  await rm(folder, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], {
    encoding: 'utf8',
  }).trim();

async function linkedRepo(): Promise<string> {
  const remote = join(folder, 'remote.git');
  const repo = join(folder, 'widgets');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote]);
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  await writeFile(join(repo, 'notes.txt'), 'one\n');
  await mkdir(join(repo, 'apps', 'web'), { recursive: true });
  await writeFile(join(repo, 'apps', 'web', 'page.txt'), 'page\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'base');
  git(repo, 'remote', 'add', 'origin', REMOTE_URL);
  git(repo, 'config', `url.${remote}.insteadOf`, REMOTE_URL);
  git(repo, 'push', '-q', 'origin', 'main');
  return repo;
}

async function place(runId: string) {
  return placeChat({ db: t.db, branchPrefix: 'spark' }, await loadRunInput(t.db, runId), true);
}

async function projectId(): Promise<string> {
  const { rows } = await t.db.query<{ id: string }>('SELECT id FROM projects');
  return rows[0]!.id;
}

async function storedPlaces() {
  const projects = await t.db.query<{ root_path: string }>('SELECT root_path FROM projects');
  const worktrees = await t.db.query<{ repo_root: string; path: string }>(
    'SELECT repo_root, path FROM chat_worktrees WHERE removed_at IS NULL',
  );
  return { roots: projects.rows.map((row) => row.root_path), worktrees: worktrees.rows };
}

async function waitForLockWaiters(id: string, count: number): Promise<void> {
  for (;;) {
    const { rows } = await t.db.query<{ waiting: number }>(
      `SELECT count(*)::int AS waiting FROM pg_stat_activity
       WHERE wait_event_type = 'Lock' AND query LIKE '%FROM projects WHERE id = $1 AND workspace_id = $2 FOR UPDATE%'`,
    );
    if (rows[0]!.waiting >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const locate = async (root: string) =>
  locateProject({ db: t.db, workspaceId: t.workspaceId }, await projectId(), root);

describe('locating a moved project folder', () => {
  it('keeps a chat’s worktree, branch and uncommitted edits', async () => {
    const repo = await linkedRepo();
    const { runId } = await doRun(t, repo);
    const first = await place(runId);
    const copy = first.input.projectRoots[0]!;
    expect(copy).toContain(join(repo, '.spark', 'worktrees'));
    const branch = git(copy, 'rev-parse', '--abbrev-ref', 'HEAD');
    await writeFile(join(copy, 'notes.txt'), 'edited, not committed\n');
    const { rows } = await t.db.query<{ id: string }>('SELECT id FROM projects');
    await linkedRepos({ db: t.db, workspaceId: t.workspaceId });

    const moved = join(folder, 'moved');
    await rename(repo, moved);
    await locateProject({ db: t.db, workspaceId: t.workspaceId }, rows[0]!.id, moved);
    const again = await place(runId);

    const copyNow = again.input.projectRoots[0]!;
    expect(copyNow).toBe(join(moved, copy.slice(repo.length + 1)));
    expect(await readFile(join(copyNow, 'notes.txt'), 'utf8')).toBe('edited, not committed\n');
    expect(git(copyNow, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(branch);
    expect(git(copyNow, 'status', '--porcelain')).toBe('M notes.txt');
    expect(git(moved, 'worktree', 'list')).toContain(copyNow);
    const stored = await t.db.query<{ repo_root: string; path: string }>(
      'SELECT repo_root, path FROM chat_worktrees WHERE removed_at IS NULL',
    );
    expect(stored.rows).toEqual([{ repo_root: moved, path: copyNow }]);
  });

  it('moves the worktree of a project linked below the repository’s top', async () => {
    const repo = await linkedRepo();
    const { runId } = await doRun(t, join(repo, 'apps', 'web'));
    const copy = (await place(runId)).input.projectRoots[0]!;
    expect(copy).toMatch(/apps\/web\/\.spark\/worktrees\/[^/]+\/apps\/web$/);
    await writeFile(join(copy, 'page.txt'), 'edited page\n');
    await linkedRepos({ db: t.db, workspaceId: t.workspaceId });

    const moved = join(folder, 'moved');
    await rename(repo, moved);
    await locate(join(moved, 'apps', 'web'));
    const copyNow = (await place(runId)).input.projectRoots[0]!;

    expect(copyNow).toBe(join(moved, copy.slice(repo.length + 1)));
    expect(git(copyNow, 'status', '--porcelain')).toBe('M apps/web/page.txt');
    expect(await readFile(join(copyNow, 'page.txt'), 'utf8')).toBe('edited page\n');
  });

  it('changes nothing in Spark when a worktree can’t be reconnected, and works when tried again', async () => {
    const repo = await linkedRepo();
    const copies: string[] = [];
    for (const task of ['one', 'two', 'three']) {
      const { conversationId } = await linkedConversation(t, repo);
      const copy = (await place(await sendDo(t, conversationId, task))).input.projectRoots[0]!;
      await writeFile(join(copy, 'notes.txt'), `${task}, not committed\n`);
      copies.push(copy);
    }
    await linkedRepos({ db: t.db, workspaceId: t.workspaceId });
    const before = await storedPlaces();
    expect(before.worktrees).toHaveLength(3);

    const moved = join(folder, 'moved');
    await rename(repo, moved);
    const copiesNow = copies.map((copy) => join(moved, copy.slice(repo.length + 1)));
    const broken = join(copiesNow[1]!, '.git');
    const link = await readFile(broken, 'utf8');
    await writeFile(broken, 'not a git link\n');
    await expect(locate(moved)).rejects.toThrow(/couldn’t reconnect .* nothing in Spark changed/);
    expect(await storedPlaces()).toEqual(before);

    await writeFile(broken, link);
    await locate(moved);
    const after = await storedPlaces();
    expect(after.roots).toEqual([moved]);
    expect(after.worktrees.map((row) => row.path).toSorted()).toEqual(copiesNow.toSorted());
    for (const copy of copiesNow) expect(git(copy, 'status', '--porcelain')).toBe('M notes.txt');
  });

  it('moves the project once when two Locates of the same folder race', async () => {
    const repo = await linkedRepo();
    const { runId } = await doRun(t, repo);
    const copy = (await place(runId)).input.projectRoots[0]!;
    await linkedRepos({ db: t.db, workspaceId: t.workspaceId });
    const moved = join(folder, 'moved');
    await rename(repo, moved);

    const id = await projectId();
    const holder = await t.db.connect();
    await holder.query('BEGIN');
    await holder.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [id]);
    const racing = [locate(moved), locate(moved)];
    await waitForLockWaiters(id, 2);
    await holder.query('COMMIT');
    holder.release();
    const results = await Promise.all(racing);

    expect(results.map((project) => project.rootPath)).toEqual([moved, moved]);
    const copyNow = join(moved, copy.slice(repo.length + 1));
    expect(await storedPlaces()).toEqual({
      roots: [moved],
      worktrees: [{ repo_root: moved, path: copyNow }],
    });
    expect(git(moved, 'worktree', 'list')).toContain(copyNow);
    expect((await locate(moved)).rootPath).toBe(moved);
  });
});
