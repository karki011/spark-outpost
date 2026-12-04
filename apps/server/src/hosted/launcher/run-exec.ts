import { spawn, type ChildProcess } from 'node:child_process';
import { lstatSync, mkdirSync, rmSync } from 'node:fs';
import { constants } from 'node:os';
import { FRAME, FrameDecoder, frameJson, type Frame } from './framing.ts';

interface Start {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
}

const SPAWN_FAILED = 127;
const decoder = new FrameDecoder();
let child: ChildProcess | null = null;

function fail(message: string, code = SPAWN_FAILED): never {
  process.stderr.write(`spark run: ${message}\n`);
  process.exit(code);
}

function killGroup(): void {
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    return;
  }
}

function exitCodeOf(code: number | null, signal: NodeJS.Signals | null): number {
  if (code !== null) return code;
  return 128 + (signal ? (constants.signals[signal] ?? 0) : 0);
}

function startOf(frame: Frame): Start {
  if (frame.type !== FRAME.start) fail('the first frame must start the command');
  return frameJson(frame) as Start;
}

function ensureTemp(): void {
  const temp = process.env.TMPDIR;
  if (!temp) return;
  const found = lstatSync(temp, { throwIfNoEntry: false });
  if (found && !found.isDirectory()) rmSync(temp, { force: true });
  mkdirSync(temp, { recursive: true, mode: 0o700 });
}

function begin(start: Start): void {
  try {
    ensureTemp();
  } catch {
    fail('could not prepare the temporary folder');
  }
  const started = spawn(start.command, start.args, {
    cwd: start.cwd,
    env: { ...process.env, ...start.env },
    stdio: ['pipe', 'inherit', 'inherit'],
    detached: true,
  });
  child = started;
  started.stdin?.on('error', () => undefined);
  started.on('error', (error) => fail(`could not start the command (${error.message})`));
  started.on('exit', (code, signal) => {
    killGroup();
    process.exit(exitCodeOf(code, signal));
  });
}

function writeToChild(payload: Buffer): void {
  const input = child?.stdin;
  if (!input || input.write(payload) || process.stdin.isPaused()) return;
  process.stdin.pause();
  const resume = () => {
    input.off('drain', resume);
    input.off('close', resume);
    process.stdin.resume();
  };
  input.on('drain', resume);
  input.on('close', resume);
}

function handle(frame: Frame): void {
  if (!child) return begin(startOf(frame));
  if (frame.type === FRAME.stdin) writeToChild(frame.payload);
  else if (frame.type === FRAME.stdinEnd) child.stdin?.end();
}

process.stdin.on('data', (chunk: Buffer) => {
  try {
    for (const frame of decoder.push(chunk)) handle(frame);
  } catch {
    killGroup();
    fail('the launcher sent a malformed frame');
  }
});

process.stdin.on('end', () => {
  killGroup();
  process.exit(child ? 137 : SPAWN_FAILED);
});
