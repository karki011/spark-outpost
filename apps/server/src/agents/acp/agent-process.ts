import { Readable, Writable } from 'node:stream';
import * as acp from '@agentclientprotocol/sdk/unstable';
import type { ProtocolObserver } from '../../providers/provider.ts';
import type { AgentLaunch } from './agents.ts';
import { tapStream } from './protocol-tap.ts';
import { runSandbox } from '../../hosted/sandbox/run-sandbox.ts';

const STDERR_TAIL_BYTES = 4_000;

export class AgentExitedError extends Error {
  constructor(
    readonly exitCode: number | null,
    readonly signal: NodeJS.Signals | null,
  ) {
    super(`Agent process exited (code ${exitCode ?? 'none'}, signal ${signal ?? 'none'}).`);
  }
}

export interface AgentProcess {
  stream: acp.Stream;
  exited: Promise<never>;
  stderrTail(): string;
  stopping(): void;
  kill(): Promise<void>;
}

export function startAgentProcess(
  runKey: string | null,
  launch: AgentLaunch,
  cwd: string,
  env: Record<string, string>,
  observer?: ProtocolObserver,
  ownGroup = false,
): AgentProcess {
  const started = runSandbox().spawn(runKey, {
    command: launch.command,
    args: launch.args,
    env: { ...env, ...launch.env },
    cwd,
    ownGroup,
  });
  const { child } = started;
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
  const stream = acp.ndJsonStream(
    Writable.toWeb(child.stdin),
    Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
  );
  return {
    stream: observer ? tapStream(stream, observer) : stream,
    exited,
    stderrTail: () => stderr,
    stopping: () => started.stopping(),
    kill: () => started.killTree(),
  };
}
