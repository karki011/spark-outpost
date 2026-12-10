import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { placeChat } from '../src/orchestration/chat-place.ts';
import { locateProject } from '../src/projects/locate-project.ts';
import { linkedRepos } from '../src/projects/repo-identity.ts';
import { loadRunInput } from '../src/workflow/run-input.ts';
import { doRun } from './approval-support.ts';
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
});
