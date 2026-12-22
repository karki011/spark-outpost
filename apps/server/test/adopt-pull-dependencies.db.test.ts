import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canPrepareBehind } from '../src/orchestration/place-dependencies.ts';
import {
  insertChatWorktree,
  liveChatWorktree,
  type ChatWorktree,
} from '../src/persistence/chat-worktrees.ts';
import { adoptPull, type AdoptDeps } from '../src/projects/adopt-pull.ts';
import {
  dependencyJobs,
  unfinishedDependencies,
  type DependencyJobs,
} from '../src/projects/dependency-jobs.ts';
import { takeDependencyFailure } from '../src/projects/dependency-failure.ts';
import { removeWorktreeDir } from '../src/projects/chat-worktrees.ts';
import { isAlive } from '../src/terminal/process-group.ts';
import { linkedConversation, sendDo } from './approval-support.ts';
import { git, write } from './ship-support.ts';
import { createTestDb, type TestDb } from './support.ts';
import { auditOf } from './turn-support.ts';

const ORIGIN = 'https://github.com/acme/widgets.git';
const HEAD = 'alice/new-lockfile';
const NEW_LOCK = "lockfileVersion: '9.0'\n# pull request\n";
const INSTALLER = [
  '#!/bin/sh',
  'log="$SPARK_TEST_INSTALL_LOG"',
  'if [ -f "$log.pid" ] && kill -0 "$(cat "$log.pid")" 2>/dev/null; then echo "overlap" >> "$log"; fi',
  'echo $$ > "$log.pid"',
  'echo "start $$ $(tail -1 pnpm-lock.yaml) $*" >> "$log"',
  'while [ ! -f "$SPARK_TEST_INSTALL_RELEASE" ]; do sleep 0.1; done',
  'if [ -f "$SPARK_TEST_INSTALL_RELEASE.fail" ]; then echo "registry broke"; exit 1; fi',
  'mkdir -p node_modules && cp pnpm-lock.yaml node_modules/installed',
  '',
].join('\n');
const WAIT = { timeout: 20_000, interval: 50 };

let t: TestDb;
let base: string;
let root: string;
let log: string;
let release: string;
let api: DependencyJobs;
let worker: DependencyJobs;

const starts = () =>
  existsSync(log)
    ? readFileSync(log, 'utf8')
        .split('\n')
        .filter((line) => line.startsWith('start '))
    : [];
const pidOf = (line: string) => Number(line.split(' ')[1]);

const pull = {
  number: 12,
  title: 'New lockfile',
  url: 'https://github.com/acme/widgets/pull/12',
  author: { login: 'alice' },
  headRefName: HEAD,
  baseRefName: 'main',
  isCrossRepository: false,
  maintainerCanModify: false,
  headRepository: { name: 'widgets' },
  headRepositoryOwner: { login: 'acme' },
  state: 'OPEN',
};

const deps = (): AdoptDeps => ({
  db: t.db,
  workspaceId: t.workspaceId,
  branchPrefix: 'spark',
  dependencies: api,
  runner: async () => ({
    gh: '/usr/bin/false',
    runCommand: async (_file, args) => ({
      code: 0,
      stdout: args[0] === 'pr' ? JSON.stringify(pull) : 'false',
      stderr: '',
    }),
  }),
});

async function chat() {
  const linked = await linkedConversation(t, root);
  const runId = await sendDo(t, linked.conversationId, 'Tidy the notes');
  await t.db.query("UPDATE runs SET status = 'succeeded' WHERE id = $1", [runId]);
  return { ...linked, runId };
}

const worktreeOf = async (of: { conversationId: string; projectId: string }) =>
  (await liveChatWorktree(t.db, of.conversationId, of.projectId))!;

async function withWorktree() {
  const linked = await chat();
  const copy = join(root, '.spark', 'worktrees', 'chat-copy');
  git(root, 'worktree', 'add', '-q', '-b', 'spark/tidy', copy, 'main');
  const record: ChatWorktree = {
    id: randomUUID(),
    conversationId: linked.conversationId,
    projectId: linked.projectId,
    repoRoot: root,
    path: copy,
    branch: 'spark/tidy',
    baseBranch: 'main',
    baseCommit: git(copy, 'rev-parse', 'HEAD'),
    landedCommit: null,
    inPlace: false,
    ownsBranch: true,
  };
  await insertChatWorktree(t.db, record);
  return { ...linked, copy };
}

const adopt = (of: { conversationId: string; projectId: string }) =>
  adoptPull(deps(), of.conversationId, { projectId: of.projectId, number: 12 });

const audited = async (runId: string) =>
  (await auditOf(t, runId)).filter((entry) => entry.method === 'deps/prepare');

beforeEach(async () => {
  t = await createTestDb();
  base = realpathSync(mkdtempSync(join(tmpdir(), 'spark-adopt-deps-')));
  root = join(base, 'widgets');
  log = join(base, 'install.log');
  release = join(base, 'release');
  mkdirSync(join(base, 'bin'));
  await write(base, 'bin/pnpm', INSTALLER);
  chmodSync(join(base, 'bin', 'pnpm'), 0o755);
  vi.stubEnv('PATH', `${join(base, 'bin')}:${process.env.PATH}`);
  vi.stubEnv('SPARK_TEST_INSTALL_LOG', log);
  vi.stubEnv('SPARK_TEST_INSTALL_RELEASE', release);
  const bare = join(base, 'origin.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  execFileSync('git', ['init', '-q', '-b', 'main', root]);
  git(root, 'config', 'user.name', 'Test Person');
  git(root, 'config', 'user.email', 'test@example.test');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'config', `url.${bare}.insteadOf`, ORIGIN);
  git(root, 'remote', 'add', 'origin', ORIGIN);
  await write(root, 'package.json', '{"name":"app","packageManager":"pnpm@10.0.0"}');
  await write(root, 'pnpm-lock.yaml', "lockfileVersion: '9.0'\n");
  await write(root, '.gitignore', 'node_modules\n.spark\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'start');
  git(root, 'push', '-q', 'origin', 'main');
  git(root, 'checkout', '-q', '-b', 'pull');
  await write(root, 'pnpm-lock.yaml', NEW_LOCK);
  git(root, 'commit', '-qam', 'New lockfile');
  git(root, 'push', '-q', 'origin', `pull:${HEAD}`);
  git(root, 'checkout', '-q', 'main');
  api = dependencyJobs();
  worker = dependencyJobs();
});

afterEach(async () => {
  await Promise.all([api.stopAll(), worker.stopAll()]);
  vi.unstubAllEnvs();
  await rm(base, { recursive: true, force: true });
  await t.cleanup();
});

describe.skipIf(process.platform === 'win32')(
  'dependencies of an adopted pull request',
  { timeout: 60_000 },
  () => {
    it('ends the job still running in the chat’s worktree, then installs the pull request’s lockfile', async () => {
      const of = await withWorktree();
      const first = worker.start(of.copy, { main: root, copy: of.copy });
      await vi.waitFor(() => expect(starts()).toHaveLength(1), WAIT);
      await adopt(of);
      expect(await first).toMatchObject({ outcome: 'stopped' });
      expect(isAlive(pidOf(starts()[0]!))).toBe(false);
      expect(await unfinishedDependencies(of.copy)).toBe(true);
      expect(await canPrepareBehind({ main: root, copy: of.copy })).toBe(false);
      await vi.waitFor(() => expect(starts()).toHaveLength(2), WAIT);
      expect(starts()[1]).toContain('# pull request');
      expect(readFileSync(log, 'utf8')).not.toContain('overlap');
      await write(base, 'release', '');
      await vi.waitFor(async () => expect(await audited(of.runId)).toHaveLength(1), WAIT);
      expect((await audited(of.runId))[0]!.payload).toMatchObject({ outcome: 'prepared' });
      expect(await unfinishedDependencies(of.copy)).toBe(false);
      expect(readFileSync(join(of.copy, 'node_modules', 'installed'), 'utf8')).toBe(NEW_LOCK);
    });

    it('installs the new lockfile without install scripts when nothing was cut off', async () => {
      const of = await withWorktree();
      await adopt(of);
      await vi.waitFor(() => expect(starts()).toHaveLength(1), WAIT);
      expect(starts()[0]).toContain('--ignore-scripts');
      await write(base, 'release', '');
      await vi.waitFor(async () => expect(await unfinishedDependencies(of.copy)).toBe(false), WAIT);
    });

    it('finishes that install in another process after a quit', async () => {
      const of = await withWorktree();
      await adopt(of);
      await vi.waitFor(() => expect(starts()).toHaveLength(1), WAIT);
      await api.stopAll();
      const again = worker.start(of.copy, { main: root, copy: of.copy });
      await vi.waitFor(() => expect(starts()).toHaveLength(2), WAIT);
      await write(base, 'release', '');
      expect(await again).toMatchObject({ outcome: 'prepared', prep: { method: 'install' } });
    });

    it('starts the stopped job again when the branch could not be switched', async () => {
      const of = await withWorktree();
      void worker.start(of.copy, { main: root, copy: of.copy });
      await vi.waitFor(() => expect(starts()).toHaveLength(1), WAIT);
      await t.db.query(
        `ALTER TABLE chat_worktrees ADD CONSTRAINT refuse_switch CHECK (branch <> '${HEAD}')`,
      );
      try {
        await expect(adopt(of)).rejects.toThrow(/refuse_switch/);
      } finally {
        await t.db.query('ALTER TABLE chat_worktrees DROP CONSTRAINT refuse_switch');
      }
      expect((await worktreeOf(of)).branch).toBe('spark/tidy');
      expect(git(of.copy, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('spark/tidy');
      await vi.waitFor(() => expect(starts()).toHaveLength(2), WAIT);
      expect(starts()[1]).toContain('--offline');
    });

    it('marks a new worktree unfinished before adopting returns, and removal ends its installer', async () => {
      const of = await chat();
      await adopt(of);
      const { path: copy } = await worktreeOf(of);
      expect(await unfinishedDependencies(copy)).toBe(true);
      const waiting = worker.start(copy, { main: root, copy });
      await vi.waitFor(() => expect(starts()).toHaveLength(1), WAIT);
      await removeWorktreeDir(root, copy);
      expect(isAlive(pidOf(starts()[0]!))).toBe(false);
      expect(existsSync(copy)).toBe(false);
      await worker.stopAll();
      await waiting;
    });

    it('keeps a failed install for the next message and records it', async () => {
      await write(base, 'release.fail', '');
      await write(base, 'release', '');
      const of = await chat();
      await adopt(of);
      const { path: copy } = await worktreeOf(of);
      await vi.waitFor(async () => expect(await audited(of.runId)).toHaveLength(1), WAIT);
      expect((await audited(of.runId))[0]!.payload).toMatchObject({ outcome: 'out_of_date' });
      expect((await takeDependencyFailure(copy))?.note).toContain('registry broke');
      expect(await takeDependencyFailure(copy)).toBeNull();
    });
  },
);
