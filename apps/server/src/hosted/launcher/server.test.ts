import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { launcherRequest, openExec, runExec } from '../../../test/launcher-client.ts';
import { LAUNCHER_TOKEN, launcherSettings } from '../../../test/launcher-settings.ts';
import { runContainers } from './containers.ts';
import { runKeyOf } from './docker-args.ts';
import type { DockerResult, DockerRunner } from './docker.ts';
import { FRAME, MAX_FRAME_PAYLOAD, encodeFrame, encodeJsonFrame } from './framing.ts';
import { launcherServer, type LauncherServer } from './server.ts';

const settings = launcherSettings();
const ID = 'run-1';
const SECRET = 'sk-ant-api03-very-secret-value';
const KEY = runKeyOf(settings, ID);
const OWNED = { 'spark.run': ID, 'spark.install': 'spark-outpost-hosted', 'spark.run-key': KEY };
const ECHO_UNTIL_STDIN_END = `
let seen = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  seen = Buffer.concat([seen.subarray(-5), chunk]);
  const ended = seen.subarray(-5).equals(Buffer.from([3, 0, 0, 0, 0]));
  process.stdout.write(chunk, () => ended && process.exit(0));
});`;

interface Fake {
  calls: string[][];
  labels: Record<string, string> | null;
  running: boolean;
  children: ChildProcess[];
  imageLabels: Record<string, string> | null;
  prepGate: Promise<void> | null;
}

function fakeDocker(fake: Fake): DockerRunner {
  const ok = (stdout = ''): DockerResult => ({ code: 0, stdout, stderr: '' });
  return {
    async run(args) {
      fake.calls.push([...args]);
      if (args[0] === 'container' && args[1] === 'inspect') {
        if (!fake.labels) return { code: 1, stdout: '', stderr: 'Error: No such container: x' };
        return ok(
          JSON.stringify({ Config: { Labels: fake.labels }, State: { Running: fake.running } }),
        );
      }
      if (args[0] === 'image') return ok(JSON.stringify(fake.imageLabels));
      if (args[0] === 'create') fake.labels = OWNED;
      if (args[0] === 'run' && fake.prepGate) await fake.prepGate;
      if (args[0] === 'start') fake.running = true;
      if (args[0] === 'stop' || args[0] === 'rm') {
        fake.running = false;
        for (const child of fake.children) child.kill('SIGKILL');
      }
      if (args[0] === 'rm') fake.labels = null;
      if (args[0] === 'ps') {
        const row = {
          Labels: `spark.install=spark-outpost-hosted,spark.run=run-1,spark.run-key=${KEY}`,
          Names: 'spark-run.run-1.spark-outpost-hosted',
          State: 'running',
          CreatedAt: 'now',
        };
        const stranger = {
          ...row,
          Labels: 'spark.install=spark-outpost-hosted,spark.run=run-2',
          Names: 'not-ours',
        };
        return ok(`${JSON.stringify(row)}\n${JSON.stringify(stranger)}\n`);
      }
      if (args[0] === 'stats')
        return ok(
          `${JSON.stringify({ Name: 'spark-run.run-1.spark-outpost-hosted', MemUsage: '1.5MiB / 4GiB' })}\n`,
        );
      if (args[0] === 'logs') return ok('log line\n');
      return ok();
    },
    spawn(args) {
      fake.calls.push([...args]);
      const child = spawn(process.execPath, ['-e', ECHO_UNTIL_STDIN_END], { stdio: 'pipe' });
      fake.children.push(child);
      return child;
    },
  };
}

let folder: string;
let socketPath: string;
let launcher: LauncherServer;
let fake: Fake;
let logged: string[];

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'sl-'));
  socketPath = join(folder, 'l.sock');
  fake = {
    calls: [],
    labels: null,
    running: false,
    children: [],
    imageLabels: null,
    prepGate: null,
  };
  logged = [];
  launcher = launcherServer(
    LAUNCHER_TOKEN,
    runContainers(settings, fakeDocker(fake)),
    (operation, id) => logged.push(`${operation} ${id ?? ''}`),
  );
  await new Promise<void>((resolve) => launcher.server.listen(socketPath, resolve));
});

afterEach(async () => {
  if (launcher.server.listening) await launcher.close();
  rmSync(folder, { recursive: true, force: true });
});

const start = {
  command: 'claude',
  args: ['--print'],
  cwd: `/work/trees/${ID}/w`,
  env: { ANTHROPIC_API_KEY: SECRET },
};

describe('launcher server', () => {
  it('refuses requests without the right token', async () => {
    expect((await launcherRequest(socketPath, null, 'GET', '/runs')).status).toBe(401);
    expect((await launcherRequest(socketPath, `${LAUNCHER_TOKEN}x`, 'GET', '/runs')).status).toBe(
      401,
    );
    const upgrade = await openExec(socketPath, 'wrong-token', ID, start);
    expect('status' in upgrade && upgrade.status).toBe(401);
    expect(fake.calls).toEqual([]);
  });

  it('refuses unknown routes, malformed ids, bodies and exec without an upgrade', async () => {
    const call = (method: string, path: string, body?: string) =>
      launcherRequest(socketPath, LAUNCHER_TOKEN, method, path, body).then(
        (response) => response.status,
      );
    expect(await call('GET', '/containers')).toBe(404);
    expect(await call('POST', '/runs')).toBe(404);
    expect(await call('POST', '/runs/..%2Fx/stop')).toBe(400);
    expect(await call('POST', '/runs/a.b/stop')).toBe(400);
    expect(await call('POST', `/runs/${ID}/stop`, 'x'.repeat(10))).toBe(413);
    expect(await call('POST', `/runs/${ID}/exec`)).toBe(426);
    expect(await call('GET', `/runs/${ID}/logs?tail=0`)).toBe(400);
    expect(await call('GET', `/runs/${ID}/logs?tail=5000`)).toBe(400);
    expect(fake.calls).toEqual([]);
  });

  it.each([
    ['another install', { ...OWNED, 'spark.install': 'someone-else' }],
    ['no run key', { 'spark.run': ID, 'spark.install': 'spark-outpost-hosted' }],
    ['another run’s key', { ...OWNED, 'spark.run-key': runKeyOf(settings, 'run-2') }],
  ])('refuses to touch a container with %s', async (_name, labels) => {
    fake.labels = labels;
    for (const [method, path] of [
      ['POST', `/runs/${ID}/stop`],
      ['DELETE', `/runs/${ID}`],
      ['GET', `/runs/${ID}/logs`],
    ] as const) {
      expect((await launcherRequest(socketPath, LAUNCHER_TOKEN, method, path)).status).toBe(403);
    }
    const result = await runExec(socketPath, LAUNCHER_TOKEN, ID, start);
    expect(result.error).toMatch(/not one of this Spark/);
    expect(fake.calls.every((args) => args[0] === 'container')).toBe(true);
  });

  it('refuses to create a run container from an image that carries a launcher label', async () => {
    fake.imageLabels = { 'spark.run-key': 'planted' };
    const result = await runExec(socketPath, LAUNCHER_TOKEN, ID, start);
    expect(result.error).toMatch(/carries the label spark\.run-key/);
    expect(fake.calls.map((args) => args[0])).toEqual(['container', 'image']);
  });

  it('answers 404 for a run with no container', async () => {
    expect(
      (await launcherRequest(socketPath, LAUNCHER_TOKEN, 'POST', `/runs/${ID}/stop`)).status,
    ).toBe(404);
  });

  it('lists only this install’s well-named run containers with their memory', async () => {
    const response = await launcherRequest(socketPath, LAUNCHER_TOKEN, 'GET', '/runs');
    expect(JSON.parse(response.body)).toEqual({
      runs: [{ id: ID, state: 'running', created: 'now', memoryBytes: 1.5 * 1024 * 1024 }],
    });
  });

  it('stops, removes and reads logs of an owned container', async () => {
    fake.labels = OWNED;
    const call = (method: string, path: string) =>
      launcherRequest(socketPath, LAUNCHER_TOKEN, method, path);
    expect((await call('POST', `/runs/${ID}/stop`)).status).toBe(204);
    expect(await call('GET', `/runs/${ID}/logs?tail=5`)).toEqual({
      status: 200,
      body: 'log line\n',
    });
    expect((await call('DELETE', `/runs/${ID}`)).status).toBe(204);
    expect(fake.calls.map((args) => args[0])).toEqual([
      'container',
      'stop',
      'container',
      'logs',
      'container',
      'rm',
    ]);
  });

  it('creates and starts the container, then sends the request only over the exec’s stdin', async () => {
    const result = await runExec(socketPath, LAUNCHER_TOKEN, ID, start, 'typed input');
    expect(fake.calls.map((args) => args[0])).toEqual([
      'container',
      'image',
      'run',
      'create',
      'start',
      'exec',
    ]);
    for (const args of fake.calls) expect(args.join('\0')).not.toContain(SECRET);
    for (const args of fake.calls) expect(args.join('\0')).not.toContain('--print');
    expect(result.stdout).toContain(SECRET);
    expect(result.stdout).toContain('typed input');
    expect(result.code).toBe(0);
    expect(logged.join('\n')).not.toContain(SECRET);
    expect(logged.join('\n')).not.toContain('claude');
  });

  it('refuses an invalid exec request before touching Docker', async () => {
    const result = await runExec(socketPath, LAUNCHER_TOKEN, ID, {
      ...start,
      env: { LD_PRELOAD: '/x.so' },
    });
    expect(result.error).toMatch(/environment name/);
    expect(fake.calls).toEqual([]);
  });

  it('closes the connection of a refused exec once the caller ends its side', async () => {
    const raw = connect({ path: socketPath, allowHalfOpen: true });
    const request = [
      `POST /runs/${ID}/exec HTTP/1.1`,
      'Host: launcher',
      `Authorization: Bearer ${LAUNCHER_TOKEN}`,
      'Connection: Upgrade',
      'Upgrade: spark-exec',
      '',
      '',
    ].join('\r\n');
    const ended = new Promise((resolve) => raw.on('end', resolve));
    raw.resume();
    raw.write(
      Buffer.concat([
        Buffer.from(request),
        encodeJsonFrame(FRAME.start, { ...start, env: { LD_PRELOAD: '/x.so' } }),
      ]),
    );
    await ended;
    raw.end();
    const open = () =>
      new Promise<number>((resolve) =>
        launcher.server.getConnections((_, count) => resolve(count)),
      );
    await expect.poll(open).toBe(0);
    raw.destroy();
  });

  it('refuses a stream whose first frame is not a start frame', async () => {
    const session = await openExec(socketPath, LAUNCHER_TOKEN, ID, encodeFrame(FRAME.stdin, 'x'));
    if (!('socket' in session)) throw new Error('expected an upgrade');
    expect((await session.result).error).toMatch(/first frame/);
    expect(fake.calls).toEqual([]);
  });

  it('refuses an oversized frame', async () => {
    const header = Buffer.alloc(5);
    header.writeUInt8(FRAME.start, 0);
    header.writeUInt32BE(MAX_FRAME_PAYLOAD + 1, 1);
    const session = await openExec(socketPath, LAUNCHER_TOKEN, ID, header);
    if (!('socket' in session)) throw new Error('expected an upgrade');
    expect((await session.result).error).toMatch(/too large/);
    expect(fake.calls).toEqual([]);
  });

  it('kills the exec when the connection drops', async () => {
    const session = await openExec(socketPath, LAUNCHER_TOKEN, ID, start);
    if (!('socket' in session)) throw new Error('expected an upgrade');
    await vi.waitFor(() => expect(fake.children).toHaveLength(1));
    const child = fake.children[0]!;
    const exited = new Promise((resolve) => child.once('exit', (_code, signal) => resolve(signal)));
    session.socket.destroy();
    expect(await exited).toBe('SIGKILL');
  });

  it.each([
    ['stop', 'POST', `/runs/${ID}/stop`, 'stop'],
    ['delete', 'DELETE', `/runs/${ID}`, 'rm'],
  ])(
    'applies a %s that arrives while the first exec is starting after it, and ends that exec',
    async (_name, method, path, verb) => {
      let release = () => undefined as void;
      fake.prepGate = new Promise<void>((resolve) => (release = resolve));
      const session = await openExec(socketPath, LAUNCHER_TOKEN, ID, start);
      if (!('socket' in session)) throw new Error('expected an upgrade');
      await vi.waitFor(() => expect(fake.calls.some((args) => args[0] === 'run')).toBe(true));
      const answered = launcherRequest(socketPath, LAUNCHER_TOKEN, method, path);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(fake.calls.some((args) => args[0] === verb)).toBe(false);
      release();
      expect((await answered).status).toBe(204);
      const result = await session.result;
      expect(result.code).toBe(137);
      expect(fake.calls.map((args) => args[0])).toEqual([
        'container',
        'image',
        'run',
        'create',
        'start',
        'exec',
        'container',
        verb,
      ]);
      expect(fake.running).toBe(false);
    },
  );

  it('takes a start frame sent in the same write as the request headers', async () => {
    const raw = connect(socketPath);
    const request = [
      `POST /runs/${ID}/exec HTTP/1.1`,
      'Host: launcher',
      `Authorization: Bearer ${LAUNCHER_TOKEN}`,
      'Connection: Upgrade',
      'Upgrade: spark-exec',
      '',
      '',
    ].join('\r\n');
    const received: Buffer[] = [];
    raw.on('data', (chunk: Buffer) => received.push(chunk));
    const closed = new Promise((resolve) => raw.on('close', resolve));
    raw.write(
      Buffer.concat([
        Buffer.from(request),
        encodeJsonFrame(FRAME.start, start),
        encodeFrame(FRAME.stdin, 'early'),
        encodeFrame(FRAME.stdinEnd),
      ]),
    );
    await closed;
    const text = Buffer.concat(received).toString('latin1');
    expect(text.startsWith('HTTP/1.1 101')).toBe(true);
    expect(text).toContain('early');
    expect(text).toContain(SECRET);
    expect(fake.calls.at(-1)?.[0]).toBe('exec');
  });

  it('stops reading stdin while the container starts and keeps it in order', async () => {
    let release = () => undefined as void;
    fake.prepGate = new Promise<void>((resolve) => (release = resolve));
    const session = await openExec(socketPath, LAUNCHER_TOKEN, ID, start);
    if (!('socket' in session)) throw new Error('expected an upgrade');
    const count = 128;
    for (let index = 0; index < count; index += 1) {
      const chunk = Buffer.alloc(64 * 1024, 46);
      chunk.write(`chunk-${index}|`);
      session.socket.write(encodeFrame(FRAME.stdin, chunk));
    }
    session.socket.write(encodeFrame(FRAME.stdinEnd));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(session.socket.writableLength).toBeGreaterThan(2 * 1024 * 1024);
    release();
    const result = await session.result;
    const seen = [...result.stdout.matchAll(/chunk-(\d+)\|/g)].map((match) => Number(match[1]));
    expect(seen).toEqual(Array.from({ length: count }, (_, index) => index));
    expect(result.code).toBe(0);
  }, 20_000);

  it('answers 400 to a malformed request target and keeps serving', async () => {
    const raw = connect(socketPath);
    const received: Buffer[] = [];
    raw.on('data', (chunk: Buffer) => received.push(chunk));
    const closed = new Promise((resolve) => raw.on('close', resolve));
    raw.write(`GET //[/ HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${LAUNCHER_TOKEN}\r\n\r\n`);
    await closed;
    expect(Buffer.concat(received).toString('latin1')).toMatch(/^HTTP\/1\.1 400/);
    expect((await launcherRequest(socketPath, LAUNCHER_TOKEN, 'GET', '/runs')).status).toBe(200);
  });

  it('ends open execs promptly when it shuts down', async () => {
    const session = await openExec(socketPath, LAUNCHER_TOKEN, ID, start);
    if (!('socket' in session)) throw new Error('expected an upgrade');
    await vi.waitFor(() => expect(fake.children).toHaveLength(1));
    const killed = new Promise((resolve) =>
      fake.children[0]!.once('exit', (_code, signal) => resolve(signal)),
    );
    const started = Date.now();
    await launcher.close();
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(await killed).toBe('SIGKILL');
    await session.result;
  });
});
