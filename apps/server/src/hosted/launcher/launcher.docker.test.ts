import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launcherRequest, openExec, runExec } from '../../../test/launcher-client.ts';
import {
  BASE_IMAGE,
  docker,
  dockerOk,
  dockerSkipReason,
  engineGet,
  eventually,
  startLauncher,
} from '../../../test/launcher-docker.ts';
import { FRAME, encodeFrame } from './framing.ts';

const skipReason = dockerSkipReason();
const SOCKET_CHECK = `
import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { createServer } from 'node:net';
import { restrictSocket } from '/launcher/socket-access.ts';
const path = '/tmp/launcher.sock';
const server = createServer((socket) => socket.end());
await new Promise((resolve) => server.listen(path, resolve));
await restrictSocket(path, { clientUid: 1000, clientGid: 1000 });
const connect = (uid) => {
  const probe = "const s=require('net').connect('" + path + "');s.on('connect',()=>{console.log('connected');process.exit(0)});s.on('error',(e)=>{console.log(e.code);process.exit(0)})";
  return spawnSync(process.execPath, ['-e', probe], { uid, gid: uid, encoding: 'utf8' }).stdout.trim();
};
const stat = statSync(path);
const result = { mode: (stat.mode & 0o777).toString(8), owner: stat.uid + ':' + stat.gid, client: connect(1000), agent: connect(999) };
server.close();
console.log(JSON.stringify(result));
`;
const suffix = randomBytes(4).toString('hex');
const install = `spark-launcher-test-${suffix}`;
const volume = `spark-launcher-test-${suffix}`;
const network = `spark-launcher-test-${suffix}`;
const image = `spark-launcher-test:${suffix}`;
const labelledImage = `spark-launcher-test:${suffix}-labelled`;
const token = randomBytes(32).toString('hex');
const SECRET = `sk-ant-api03-${randomBytes(12).toString('hex')}`;
const MEMORY_BYTES = 256 * 1024 * 1024;
const name = (id: string) => `spark-run.${id}.${install}`;
const tree = (id: string) => `/work/trees/${id}/w`;

let folder = '';
let socketPath = '';
let launcher: ChildProcess | null = null;
let launcherOutput: () => string = () => '';

function exec(
  id: string,
  command: string,
  args: string[],
  stdin?: string,
  env: Record<string, string> = {},
) {
  return runExec(socketPath, token, id, { command, args, cwd: tree(id), env }, stdin);
}

function volumeStat(paths: string[]): string {
  return dockerOk([
    'run',
    '--rm',
    '--network',
    'none',
    '-v',
    `${volume}:/v`,
    BASE_IMAGE,
    'stat',
    '-c',
    '%n %u:%g %a',
    ...paths.map((path) => `/v/${path}`),
  ]);
}

function volumeRead(path: string): string {
  return dockerOk([
    'run',
    '--rm',
    '--network',
    'none',
    '-v',
    `${volume}:/v`,
    BASE_IMAGE,
    'cat',
    `/v/${path}`,
  ]);
}

function buildImage(): void {
  const dir = mkdtempSync(join(folder, 'ctx-'));
  for (const file of ['framing.ts', 'run-exec.ts'])
    copyFileSync(join(import.meta.dirname, file), join(dir, file));
  writeFileSync(
    join(dir, 'Dockerfile'),
    `FROM ${BASE_IMAGE}\nCOPY framing.ts run-exec.ts /app/apps/server/src/hosted/launcher/\n`,
  );
  dockerOk(['build', '--pull=false', '--quiet', '-t', image, dir]);
}

function launcherEnv(runImage: string, socket = socketPath): Record<string, string> {
  return {
    SPARK_LAUNCHER_SOCKET: socket,
    SPARK_LAUNCHER_TOKEN: token,
    SPARK_LAUNCHER_CLIENT_UID: String(process.getuid!()),
    SPARK_LAUNCHER_CLIENT_GID: String(process.getgid!()),
    SPARK_RUN_IMAGE: runImage,
    SPARK_RUN_MEMORY: '256m',
    SPARK_RUN_CPUS: '1',
    SPARK_RUN_PIDS: '256',
    SPARK_RUN_NETWORK: network,
    SPARK_WORK_VOLUME: volume,
    SPARK_RUN_UID: '1000',
    SPARK_RUN_GID: '1000',
    SPARK_INSTALL: install,
  };
}

function buildLabelledImage(): void {
  const dir = mkdtempSync(join(folder, 'labelled-'));
  writeFileSync(join(dir, 'Dockerfile'), `FROM ${image}\nLABEL spark.install=${install}\n`);
  dockerOk(['build', '--pull=false', '--quiet', '-t', labelledImage, dir]);
}

function cleanUp(): void {
  launcher?.kill('SIGKILL');
  const ids = docker(['ps', '-aq', '--filter', `label=spark.install=${install}`]).stdout.split(
    '\n',
  );
  const strays = docker(['ps', '-aq', '--filter', `name=[.]${install}$`]).stdout.split('\n');
  const all = [...ids, ...strays].map((id) => id.trim()).filter(Boolean);
  if (all.length > 0) docker(['rm', '-f', ...new Set(all)]);
  docker(['volume', 'rm', '-f', volume]);
  docker(['network', 'rm', network]);
  docker(['image', 'rm', '-f', labelledImage, image]);
  if (folder) rmSync(folder, { recursive: true, force: true });
}

describe.skipIf(skipReason !== null)(
  `run launcher against real Docker${skipReason ? ` (${skipReason})` : ''}`,
  () => {
    beforeAll(async () => {
      folder = mkdtempSync(join(tmpdir(), 'sl-'));
      socketPath = join(folder, 'l.sock');
      buildImage();
      dockerOk(['volume', 'create', '--label', `spark.install=${install}`, volume]);
      dockerOk(['network', 'create', '--label', `spark.install=${install}`, network]);
      dockerOk([
        'run',
        '--rm',
        '--network',
        'none',
        '--user',
        '0:0',
        '-v',
        `${volume}:/v`,
        BASE_IMAGE,
        'install',
        '-d',
        '-o',
        '1000',
        '-g',
        '1000',
        '-m',
        '700',
        '/v/trees/a/w',
        '/v/trees/b/w',
        '/v/trees/c/w',
        '/v/trees/e/w',
        '/v/trees/f/w',
      ]);
      const started = await startLauncher(launcherEnv(image));
      launcher = started.child;
      launcherOutput = started.output;
    }, 180_000);

    afterAll(cleanUp, 60_000);

    it('round-trips stdin to stdout, stderr and the exit code', async () => {
      expect(await exec('a', 'cat', [], 'hello from stdin')).toEqual({
        stdout: 'hello from stdin',
        stderr: '',
        code: 0,
        error: null,
      });
      const failing = await exec('a', 'sh', ['-c', 'echo oops >&2; exit 7']);
      expect(failing).toMatchObject({ stderr: 'oops\n', code: 7 });
      expect((await exec('a', 'pwd', [])).stdout.trim()).toBe(tree('a'));
      expect((await exec('a', 'id', ['-u'])).stdout.trim()).toBe('1000');
      expect((await exec('a', 'no-such-command', [])).code).toBe(127);
    }, 60_000);

    it('gives the process its environment without showing it to Docker or the process list', async () => {
      const printed = await exec('a', 'sh', ['-c', 'printf %s "$SPARK_TEST_SECRET"'], undefined, {
        SPARK_TEST_SECRET: SECRET,
      });
      expect(printed.stdout).toBe(SECRET);
      const session = await openExec(socketPath, token, 'a', {
        command: 'sleep',
        args: ['4321'],
        cwd: tree('a'),
        env: { SPARK_TEST_SECRET: SECRET },
      });
      if (!('socket' in session)) throw new Error('expected an upgrade');
      await eventually(() => docker(['top', name('a')]).stdout.includes('sleep 4321'));
      const container = await engineGet(`/containers/${name('a')}/json`);
      const execIds = (JSON.parse(container) as { ExecIDs: string[] | null }).ExecIDs ?? [];
      expect(execIds.length).toBeGreaterThan(0);
      for (const execId of execIds) {
        const inspected = await engineGet(`/exec/${execId}/json`);
        expect(inspected).not.toContain(SECRET);
        expect(inspected).not.toContain('4321');
      }
      expect(container).not.toContain(SECRET);
      expect(dockerOk(['top', name('a'), '-eo', 'pid,args'])).not.toContain(SECRET);
      expect(docker(['logs', name('a')]).stdout + docker(['logs', name('a')]).stderr).not.toContain(
        SECRET,
      );
      expect(launcherOutput()).not.toContain(SECRET);

      session.socket.destroy();
      await eventually(() => !docker(['top', name('a')]).stdout.includes('sleep 4321'));
    }, 60_000);

    it('closes the command’s stdin only on a stdin-end frame', async () => {
      const session = await openExec(socketPath, token, 'a', {
        command: 'cat',
        args: [],
        cwd: tree('a'),
        env: {},
      });
      if (!('socket' in session)) throw new Error('expected an upgrade');
      session.socket.write(encodeFrame(FRAME.stdin, 'one '));
      session.socket.write(encodeFrame(FRAME.stdin, 'two'));
      session.socket.write(encodeFrame(FRAME.stdinEnd));
      expect(await session.result).toMatchObject({ stdout: 'one two', code: 0 });
    }, 60_000);

    it('creates one container when two execs start a new run at once', async () => {
      const results = await Promise.all([exec('e', 'echo', ['one']), exec('e', 'echo', ['two'])]);
      expect(results.map((result) => result.stdout).sort()).toEqual(['one\n', 'two\n']);
      expect(
        dockerOk(['ps', '-aq', '--filter', `name=^${name('e')}$`])
          .trim()
          .split('\n'),
      ).toHaveLength(1);
    }, 60_000);

    it('keeps one run out of another run’s tree', async () => {
      expect((await exec('b', 'sh', ['-c', 'echo private-b > private.txt'])).code).toBe(0);
      const peek = await exec('a', 'cat', ['/work/trees/b/w/private.txt']);
      expect(peek.code).not.toBe(0);
      expect(peek.stdout).not.toContain('private-b');
      expect((await exec('a', 'ls', ['/work/trees'])).stdout.trim()).toBe('a');
      expect((await exec('a', 'ls', ['/work'])).stdout.trim()).toBe('trees');
      for (const path of [
        '/data',
        '/secrets',
        '/work/git',
        '/work/repos',
        '/var/run/docker.sock',
      ]) {
        expect((await exec('a', 'test', ['-e', path])).code, path).toBe(1);
      }
    }, 60_000);

    it('never follows a link a run plants for its temporary folder', async () => {
      const watched = ['', 'homes', 'homes/b', 'trees', 'trees/b', 'trees/b/w'];
      const before = volumeStat(watched);
      expect(before).toContain('/v/homes 0:0 755');
      for (const target of ['/work/trees/b/w', '/work', '/homes', '/homes/b']) {
        const planted = await exec('f', 'sh', [
          '-c',
          `rm -rf "$TMPDIR" && ln -s ${target} "$TMPDIR"`,
        ]);
        expect(planted.code, target).toBe(0);
        expect((await launcherRequest(socketPath, token, 'DELETE', '/runs/f')).status).toBe(204);
        const again = await exec('f', 'sh', [
          '-c',
          '[ -d "$TMPDIR" ] && [ ! -L "$TMPDIR" ] && stat -c "%u %a" "$TMPDIR" "$HOME"',
        ]);
        expect(again, target).toMatchObject({ code: 0, stdout: '1000 700\n1000 700\n' });
        expect(volumeStat(watched), target).toBe(before);
      }
    }, 120_000);

    it('creates the container with the launcher’s limits and labels', () => {
      const inspected = JSON.parse(dockerOk(['container', 'inspect', name('a')]))[0] as {
        Config: { User: string; Labels: Record<string, string>; Env: string[] };
        HostConfig: {
          Memory: number;
          NanoCpus: number;
          PidsLimit: number;
          CapDrop: string[];
          SecurityOpt: string[];
          Init: boolean;
          NetworkMode: string;
        };
        Mounts: { Destination: string }[];
      };
      expect(inspected.HostConfig.Memory).toBe(MEMORY_BYTES);
      expect(inspected.HostConfig.NanoCpus).toBe(1e9);
      expect(inspected.HostConfig.PidsLimit).toBe(256);
      expect(inspected.HostConfig.CapDrop).toEqual(['ALL']);
      expect(inspected.HostConfig.SecurityOpt).toEqual(['no-new-privileges']);
      expect(inspected.HostConfig.Init).toBe(true);
      expect(inspected.HostConfig.NetworkMode).toBe(network);
      expect(inspected.Config.User).toBe('1000:1000');
      expect(inspected.Config.Labels).toMatchObject({ 'spark.run': 'a', 'spark.install': install });
      expect(inspected.Mounts.map((mount) => mount.Destination).sort()).toEqual([
        '/home/spark-run',
        '/work/trees/a',
      ]);
    });

    it('lists its runs and keeps files across a stop', async () => {
      expect(
        (await exec('a', 'sh', ['-c', 'echo kept > kept.txt; echo home > "$HOME/h.txt"'])).code,
      ).toBe(0);
      const listed = JSON.parse(
        (await launcherRequest(socketPath, token, 'GET', '/runs')).body,
      ) as {
        runs: { id: string; state: string; memoryBytes?: number }[];
      };
      const runA = listed.runs.find((run) => run.id === 'a');
      expect(runA?.state).toBe('running');
      expect(runA?.memoryBytes).toBeGreaterThan(0);

      expect((await launcherRequest(socketPath, token, 'POST', '/runs/a/stop')).status).toBe(204);
      const stopped = JSON.parse(
        (await launcherRequest(socketPath, token, 'GET', '/runs')).body,
      ) as {
        runs: { id: string; state: string; memoryBytes?: number }[];
      };
      expect(stopped.runs.find((run) => run.id === 'a')).toMatchObject({ state: 'stopped' });
      expect(stopped.runs.find((run) => run.id === 'a')?.memoryBytes).toBeUndefined();

      expect((await exec('a', 'cat', ['kept.txt'])).stdout).toBe('kept\n');
      expect((await exec('a', 'sh', ['-c', 'cat "$HOME/h.txt"'])).stdout).toBe('home\n');
      const logs = await launcherRequest(socketPath, token, 'GET', '/runs/a/logs?tail=5');
      expect(logs.status).toBe(200);
    }, 90_000);

    it('removes the container and leaves its files', async () => {
      expect((await exec('c', 'sh', ['-c', 'echo survives > note.txt'])).code).toBe(0);
      expect((await launcherRequest(socketPath, token, 'DELETE', '/runs/c')).status).toBe(204);
      expect(docker(['container', 'inspect', name('c')]).code).not.toBe(0);
      expect(volumeRead('trees/c/w/note.txt')).toBe('survives\n');
      expect((await launcherRequest(socketPath, token, 'DELETE', '/runs/c')).status).toBe(404);
    }, 60_000);

    it('refuses a container whose launcher labels come from its image', async () => {
      buildLabelledImage();
      dockerOk([
        'create',
        '--name',
        name('d'),
        '--label',
        'spark.run=d',
        labelledImage,
        'sleep',
        'infinity',
      ]);
      const labels = JSON.parse(
        dockerOk(['container', 'inspect', '--format', '{{json .Config.Labels}}', name('d')]),
      ) as Record<string, string>;
      expect(labels).toMatchObject({ 'spark.run': 'd', 'spark.install': install });
      const result = await exec('d', 'true', []);
      expect(result.error).toMatch(/not one of this Spark/);
      expect((await launcherRequest(socketPath, token, 'POST', '/runs/d/stop')).status).toBe(403);
      expect((await launcherRequest(socketPath, token, 'DELETE', '/runs/d')).status).toBe(403);
      expect(docker(['container', 'inspect', name('d')]).code).toBe(0);
    }, 60_000);

    it('refuses to start with a run image that carries a launcher label', async () => {
      buildLabelledImage();
      await expect(
        startLauncher(launcherEnv(labelledImage, join(folder, 'other.sock'))),
      ).rejects.toThrow(/SPARK_RUN_IMAGE carries the label spark\.install/);
    }, 60_000);

    it('lets only the client account connect to the socket', () => {
      const script = join(folder, 'socket-check.mts');
      writeFileSync(script, SOCKET_CHECK);
      const output = dockerOk([
        'run',
        '--rm',
        '--network',
        'none',
        '--user',
        '0:0',
        '-v',
        `${import.meta.dirname}:/launcher:ro`,
        '-v',
        `${script}:/check.mts:ro`,
        '--entrypoint',
        'node',
        BASE_IMAGE,
        '/check.mts',
      ]);
      expect(JSON.parse(output.trim().split('\n').pop()!)).toEqual({
        mode: '660',
        owner: '1000:1000',
        client: 'connected',
        agent: 'EACCES',
      });
    }, 60_000);

    it('ends running commands and exits promptly on SIGTERM', async () => {
      const session = await openExec(socketPath, token, 'a', {
        command: 'sleep',
        args: ['7777'],
        cwd: tree('a'),
        env: {},
      });
      if (!('socket' in session)) throw new Error('expected an upgrade');
      await eventually(() => docker(['top', name('a')]).stdout.includes('sleep 7777'));
      const exited = new Promise<number | null>((resolve) => launcher!.once('exit', resolve));
      const started = Date.now();
      launcher!.kill('SIGTERM');
      expect(await exited).toBe(0);
      expect(Date.now() - started).toBeLessThan(5_000);
      await session.result;
      await eventually(() => !docker(['top', name('a')]).stdout.includes('sleep 7777'));
    }, 60_000);
  },
);
