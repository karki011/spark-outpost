import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { constants } from 'node:os';
import type { Duplex, Readable } from 'node:stream';
import type { RunContainers } from './containers.ts';
import {
  FRAME,
  FrameDecoder,
  encodeFrame,
  encodeJsonFrame,
  frameJson,
  type Frame,
  type FrameType,
} from './framing.ts';
import { LauncherRefusal, execRequestOf } from './requests.ts';
import type { LauncherLog } from './server.ts';

function exitCodeOf(code: number | null, signal: NodeJS.Signals | null): number {
  if (code !== null) return code;
  return 128 + (signal ? (constants.signals[signal] ?? 0) : 0);
}

function messageOf(error: unknown): string {
  return error instanceof LauncherRefusal || error instanceof Error
    ? error.message
    : 'The exec failed.';
}

export function bridgeExec(
  socket: Duplex,
  id: string,
  containers: RunContainers,
  log: LauncherLog,
): void {
  const decoder = new FrameDecoder();
  const queued: Buffer[] = [];
  let child: ChildProcessWithoutNullStreams | null = null;
  let started = false;
  let finished = false;
  let draining = false;

  function finish(frame: Buffer): void {
    if (finished) return;
    finished = true;
    if (socket.destroyed) return;
    socket.end(frame);
    socket.resume();
  }

  function refuse(error: unknown): void {
    child?.kill('SIGKILL');
    finish(encodeJsonFrame(FRAME.error, { error: messageOf(error) }));
  }

  function forward(frame: Buffer): void {
    if (!child) {
      queued.push(frame);
      return;
    }
    if (!child.stdin.write(frame) && !draining) {
      draining = true;
      socket.pause();
      child.stdin.once('drain', () => {
        draining = false;
        socket.resume();
      });
    }
  }

  function pipeOut(stream: Readable, type: FrameType): void {
    stream.on('data', (chunk: Buffer) => {
      if (socket.destroyed) return;
      if (!socket.write(encodeFrame(type, chunk)) && !stream.isPaused()) {
        stream.pause();
        socket.once('drain', () => stream.resume());
      }
    });
  }

  async function begin(frame: Frame): Promise<void> {
    if (frame.type !== FRAME.start)
      throw new LauncherRefusal(400, 'The first frame must start the exec.');
    const request = execRequestOf(frameJson(frame), id);
    const spawned = await containers.startExec(id, () => !socket.destroyed && !finished);
    if (!spawned) return;
    child = spawned;
    spawned.stdin.on('error', () => undefined);
    pipeOut(spawned.stdout, FRAME.stdout);
    pipeOut(spawned.stderr, FRAME.stderr);
    spawned.on('error', () => refuse(new LauncherRefusal(502, 'Docker could not run the exec.')));
    spawned.on('close', (code, signal) =>
      finish(encodeJsonFrame(FRAME.exit, { code: exitCodeOf(code, signal) })),
    );
    spawned.stdin.write(encodeJsonFrame(FRAME.start, request));
    for (const early of queued.splice(0)) forward(early);
    if (!draining) socket.resume();
  }

  function handle(frame: Frame): void {
    if (!started) {
      started = true;
      socket.pause();
      begin(frame).catch((error: unknown) => {
        if (!(error instanceof LauncherRefusal) || error.status >= 500) log('exec failed', id);
        refuse(error);
      });
      return;
    }
    if (frame.type === FRAME.stdin) forward(encodeFrame(FRAME.stdin, frame.payload));
    else if (frame.type === FRAME.stdinEnd) forward(encodeFrame(FRAME.stdinEnd));
    else refuse(new LauncherRefusal(400, 'Only stdin frames may follow the start frame.'));
  }

  socket.on('data', (chunk: Buffer) => {
    if (finished) return;
    try {
      for (const frame of decoder.push(chunk)) handle(frame);
    } catch (error) {
      refuse(error);
    }
  });

  socket.on('end', () => socket.destroy());

  socket.on('close', () => {
    if (!finished) {
      finished = true;
      child?.kill('SIGKILL');
    }
  });
}
