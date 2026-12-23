import { execFileSync, spawn } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../persistence/db.ts';
import { removeWorktreeDir } from './chat-worktrees.ts';
import { isAlive } from '../terminal/process-group.ts';
import { dependencyJobs, type DepsEnded } from './dependency-jobs.ts';
import { pendingDir } from './dependency-lock.ts';

const CHAT = 'chat-1';
const INSTALLER = [
  '#!/bin/sh',
  'lock="$SPARK_TEST_INSTALL_LOG.pid"',
  'if [ -f "$lock" ] && kill -0 "$(cat "$lock")" 2>/dev/null; then echo "overlap $$" >> "$SPARK_TEST_INSTALL_LOG"; fi',
  'echo $$ > "$lock"',
  'echo "start $$" >> "$SPARK_TEST_INSTALL_LOG"',
  'while [ ! -f "$SPARK_TEST_INSTALL_RELEASE" ]; do sleep 0.1; done',
  'mkdir -p node_modules',
  'echo "end $$" >> "$SPARK_TEST_INSTALL_LOG"',
  '',
].join('\n');
const WAIT = { timeout: 20_000, interval: 50 };

let root: string;
let main: string;
let copy: string;
let marker: string;
let log: string;
let release: string;
let env: NodeJS.ProcessEnv;
const strays: number[] = [];

const logged = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);
const started = () =>
  logged()
    .filter((line) => line.startsWith('start '))
    .map((line) => Number(line.slice(6)));
const db = { query: async () => ({ rows: [{ repo_root: main }] }) } as unknown as Db;

async function otherSpark() {
  const code = `import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, 'dependency-jobs.ts')).href)}).then((m) => { m.dependencyJobs().start('chat-1', { main: ${JSON.stringify(main)}, copy: ${JSON.stringify(copy)} }); setInterval(() => undefined, 1000); });`;
  const child = spawn(process.execPath, ['--import', 'tsx', '-e', code], { env, stdio: 'ignore' });
  strays.push(child.pid!);
  await vi.waitFor(() => {
    expect(started()).toHaveLength(1);
    expect(existsSync(join(marker, 'process.json'))).toBe(true);
  }, WAIT);
  return { child, installer: started()[0]! };
}

async function crashingSpark(): Promise<number> {
  const { child, installer } = await otherSpark();
  const gone = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGKILL');
  await gone;
  return installer;
}

beforeEach(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'spark-deps-crash-')));
  main = join(root, 'main');
  mkdirSync(join(root, 'bin'));
  mkdirSync(main);
  writeFileSync(join(root, 'bin', 'pnpm'), INSTALLER);
  chmodSync(join(root, 'bin', 'pnpm'), 0o755);
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', main, '-c', 'user.email=t@t', '-c', 'user.name=t', ...args]);
  git('init', '-q', '-b', 'main');
  writeFileSync(join(main, 'package.json'), '{"name":"app","packageManager":"pnpm@10.0.0"}');
  writeFileSync(join(main, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
  git('add', '.');
  git('commit', '-qm', 'base');
  copy = join(main, '.spark', 'worktrees', 'one');
  git('worktree', 'add', '--quiet', '-b', 'spark/one', copy);
  marker = (await pendingDir(copy))!;
  log = join(root, 'install.log');
  release = join(root, 'release');
  env = {
    ...process.env,
    PATH: `${join(root, 'bin')}:${process.env.PATH}`,
    SPARK_TEST_INSTALL_LOG: log,
    SPARK_TEST_INSTALL_RELEASE: release,
  };
  vi.stubEnv('PATH', env.PATH!);
  vi.stubEnv('SPARK_TEST_INSTALL_LOG', log);
  vi.stubEnv('SPARK_TEST_INSTALL_RELEASE', release);
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const pid of [...strays.splice(0), ...started()]) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      continue;
    }
  }
  rmSync(root, { recursive: true, force: true });
});

describe(
  'dependency preparation after Spark crashed in the middle of it',
  { timeout: 60_000 },
  () => {
    it.skipIf(process.platform === 'win32')(
      'ends the installer the crash left running before it installs again, then finishes',
      async () => {
        const orphan = await crashingSpark();
        expect(isAlive(orphan)).toBe(true);
        const ended: DepsEnded[] = [];
        const deps = dependencyJobs({ ended: (result) => ended.push(result) });
        await deps.resume(db, CHAT, copy);
        await vi.waitFor(() => expect(started()).toHaveLength(2), WAIT);
        expect(isAlive(orphan)).toBe(false);
        const [, second] = started();
        expect(logged().slice(0, 3)).toEqual([`start ${orphan}`, `start ${second}`]);
        expect(deps.status(CHAT)).toMatchObject({ state: 'preparing' });
        writeFileSync(release, '');
        await vi.waitFor(() => expect(ended).toHaveLength(1), WAIT);
        expect(ended[0]).toMatchObject({ outcome: 'prepared', method: 'offline_install' });
        expect(logged()).toEqual([`start ${orphan}`, `start ${second}`, `end ${second}`]);
        expect(existsSync(join(copy, 'node_modules'))).toBe(true);
        expect(existsSync(marker)).toBe(false);
        expect(deps.status(CHAT)).toBeNull();
      },
    );

    it('never signals a process whose start time is not the recorded one', async () => {
      const bystander = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
        detached: true,
        stdio: 'ignore',
      });
      strays.push(bystander.pid!);
      mkdirSync(marker, { recursive: true });
      writeFileSync(
        join(marker, 'process.json'),
        JSON.stringify({ pid: bystander.pid, started: 'Thu Jan  1 00:00:00 1970' }),
      );
      writeFileSync(release, '');
      const ended: DepsEnded[] = [];
      const deps = dependencyJobs({ ended: (result) => ended.push(result) });
      await deps.resume(db, CHAT, copy);
      await vi.waitFor(() => expect(ended).toHaveLength(1), WAIT);
      expect(ended[0]).toMatchObject({ outcome: 'prepared' });
      expect(isAlive(bystander.pid!)).toBe(true);
    });
  },
);

describe.skipIf(process.platform === 'win32')(
  'dependency preparation another Spark process is running',
  { timeout: 60_000 },
  () => {
    it('is waited for, never ended or started a second time', async () => {
      const { installer } = await otherSpark();
      const jobs = dependencyJobs();
      const waiting = jobs.start('terminal-1', { main, copy });
      await vi.waitFor(() =>
        expect(jobs.status('terminal-1')).toMatchObject({ state: 'preparing' }),
      );
      await new Promise((resolve) => setTimeout(resolve, 600));
      expect(isAlive(installer)).toBe(true);
      expect(started()).toEqual([installer]);
      writeFileSync(release, '');
      expect(await waiting).toMatchObject({ outcome: 'nothing', prep: null });
      expect(logged()).toEqual([`start ${installer}`, `end ${installer}`]);
      expect(jobs.status('terminal-1')).toBeNull();
      expect(existsSync(marker)).toBe(false);
    });

    it('keeps running when the job that waits for it is stopped', async () => {
      const { installer } = await otherSpark();
      const jobs = dependencyJobs();
      const waiting = jobs.start('chat-1', { main, copy });
      await vi.waitFor(() => expect(jobs.status('chat-1')).toMatchObject({ state: 'preparing' }));
      await jobs.stop('chat-1');
      expect(await waiting).toMatchObject({ outcome: 'stopped' });
      expect(jobs.status('chat-1')).toBeNull();
      expect(isAlive(installer)).toBe(true);
      writeFileSync(release, '');
      await vi.waitFor(() => expect(existsSync(marker)).toBe(false), WAIT);
      expect(logged()).toEqual([`start ${installer}`, `end ${installer}`]);
    });

    it('is taken over when that process dies in the middle', async () => {
      const { child, installer } = await otherSpark();
      const jobs = dependencyJobs();
      const waiting = jobs.start('terminal-1', { main, copy });
      child.kill('SIGKILL');
      await vi.waitFor(() => expect(started()).toHaveLength(2), WAIT);
      expect(isAlive(installer)).toBe(false);
      writeFileSync(release, '');
      expect(await waiting).toMatchObject({ outcome: 'prepared' });
      expect(logged().some((line) => line.startsWith('overlap'))).toBe(false);
    });

    it('is ended before the worktree is removed, and the worktree is gone', async () => {
      const { child, installer } = await otherSpark();
      await removeWorktreeDir(main, copy);
      expect(isAlive(installer)).toBe(false);
      expect(isAlive(child.pid!)).toBe(true);
      expect(existsSync(copy)).toBe(false);
      expect(existsSync(marker)).toBe(false);
    });
  },
);
