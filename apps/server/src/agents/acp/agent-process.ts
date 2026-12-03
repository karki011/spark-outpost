import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import * as acp from '@agentclientprotocol/sdk/unstable';
import {
  isAlive,
  killProcessTree,
  processTreeNow,
  signalGroup,
} from '../../terminal/process-group.ts';
import type { ProtocolObserver } from '../../providers/provider.ts';
import type { AgentLaunch } from './agents.ts';
import { tapStream } from './protocol-tap.ts';
import { agentSpawn } from '../../hosted/agent-user.ts';

const STDERR_TAIL_BYTES = 4_000;

export class AgentExitedError extends Error {
  constructor(
    readonly exitCode: number | null,
    readonly signal: NodeJS.Signals | null,
  ) {
    super(`Agent process exited (code ${exitCode ?? 'none'}, signal ${signal ?? 'none'}).`);
  }
}

async function killOrphans(pids: readonly number[]): Promise<void> {
  for (const pid of pids.filter((candidate) => isAlive(candidate))) await killProcessTree(pid);
}

export interface AgentProcess {
  stream: acp.Stream;
  exited: Promise<never>;
  stderrTail(): string;
  stopping(): void;
  kill(): Promise<void>;
}

export function startAgentProcess(
  launch: AgentLaunch,
  cwd: string,
  env: Record<string, string>,
  observer?: ProtocolObserver,
  ownGroup = false,
): AgentProcess {
  const grouped = ownGroup && process.platform !== 'win32';
  const spawned = agentSpawn(launch.command, launch.args, { ...env, ...launch.env });
  const child: ChildProcessWithoutNullStreams = spawn(spawned.command, spawned.args, {
    cwd,
    env: spawned.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: grouped,
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-STDERR_TAIL_BYTES);
    observer?.stderr(chunk);
  });
  child.stdin.on('error', () => undefined);
  const exited = new Promise<never>((_, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => reject(new AgentExitedError(code, signal)));
  });
  exited.catch(() => undefined);
  let killing: Promise<void> | null = null;
  let startedBeforeStop: number[] = [];
  const stream = acp.ndJsonStream(
    Writable.toWeb(child.stdin),
    Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
  );
  return {
    stream: observer ? tapStream(stream, observer) : stream,
    exited,
    stderrTail: () => stderr,
    stopping() {
      if (child.pid === undefined || killing) return;
      startedBeforeStop = processTreeNow(child.pid);
    },
    kill() {
      const pid = child.pid;
      if (killing) return killing;
      if (pid === undefined) return Promise.resolve();
      const running = child.exitCode === null && child.signalCode === null;
      if (grouped) signalGroup(pid, 'SIGHUP');
      const ending = running
        ? killProcessTree(pid, undefined, undefined, startedBeforeStop)
        : killOrphans(startedBeforeStop);
      killing = grouped ? ending.then(() => void signalGroup(pid, 'SIGKILL')) : ending;
      return killing;
    },
  };
}
