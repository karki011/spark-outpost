import { mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import * as acp from '@agentclientprotocol/sdk/unstable';
import type { ProtocolObserver } from '../../providers/provider.ts';
import type { AgentLaunch } from './agents.ts';
import { effectiveAcpV2 } from '../../persistence/acp-v2-settings.ts';
import { protocolStream, retryLegacy, type ProtocolStream } from './v2/stream.ts';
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
  stream: ProtocolStream;
  exited: Promise<never>;
  stderrTail(): string;
  stopping(): void;
  kill(): Promise<void>;
}

function makeOwnFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), 'spark-outpost-agent-'));
  writeFileSync(join(folder, 'package.json'), '{}');
  return folder;
}

function removeOwnFolder(folder: string): Promise<void> {
  return rm(folder, { recursive: true, force: true }).catch(() => undefined);
}

export function startAgentProcess(
  runKey: string | null,
  launch: AgentLaunch,
  cwd: string,
  env: Record<string, string>,
  {
    observer,
    ownGroup = false,
    acpV2,
  }: { observer?: ProtocolObserver; ownGroup?: boolean; acpV2?: boolean | undefined } = {},
): AgentProcess {
  const launchEnv = { ...env, ...launch.env };
  const spawn = () => {
    const ownFolder = launch.ownFolder ? makeOwnFolder() : null;
    const started = runSandbox().spawn(runKey, {
      command: launch.command,
      args: launch.args,
      env: launchEnv,
      cwd: ownFolder ?? cwd,
      ownGroup,
    });
    const { child } = started;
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
    exited.catch(() => (ownFolder ? removeOwnFolder(ownFolder) : undefined));
    const stream = acp.ndJsonStream(
      Writable.toWeb(child.stdin),
      Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
    );
    return { started, stream, exited };
  };
  let stderr = '';
  let active = spawn();
  let stopping = false;
  const preview = effectiveAcpV2(acpV2 ?? null);
  let rejectExit!: (error: unknown) => void;
  const exited = new Promise<never>((_, reject) => {
    rejectExit = reject;
  });
  exited.catch(() => undefined);
  let pending: string | number | null | undefined;
  let deferred: unknown;
  const original = active;
  original.exited.catch((error: unknown) => {
    if (active !== original) return;
    if (pending !== undefined && error instanceof AgentExitedError) deferred = error;
    else rejectExit(error);
  });
  const finish = () => {
    pending = undefined;
    if (deferred) rejectExit(deferred);
  };
  const reconnect = (): acp.Stream => {
    let reader = active.stream.readable.getReader();
    let writer = active.stream.writable.getWriter();
    let first = true;
    return {
      readable: new ReadableStream<acp.AnyMessage>({
        async pull(controller) {
          const { done, value } = await reader.read().catch((error: unknown) => {
            finish();
            throw error;
          });
          if (done) {
            finish();
            controller.close();
            return;
          }
          if (pending !== undefined && !('method' in value) && value.id === pending) {
            if (!stopping && retryLegacy(value)) {
              await active.started.killTree();
              if (!stopping) {
                active = spawn();
                active.exited.catch(rejectExit);
                reader = active.stream.readable.getReader();
                writer = active.stream.writable.getWriter();
                deferred = undefined;
              }
            }
            finish();
          }
          controller.enqueue(value);
        },
        cancel: (reason) => {
          finish();
          return reader.cancel(reason);
        },
      }),
      writable: new WritableStream<acp.AnyMessage>({
        write(message) {
          if (first && 'method' in message && message.method === 'initialize' && 'id' in message)
            pending = message.id;
          first = false;
          return writer.write(message).catch((error: unknown) => {
            finish();
            throw error;
          });
        },
        close: () => writer.close(),
        abort: (reason) => writer.abort(reason),
      }),
    };
  };
  const stream = preview ? reconnect() : active.stream;
  const observed = observer ? tapStream(stream, observer) : stream;
  return {
    stream: protocolStream(observed, preview, launchEnv),
    exited,
    stderrTail: () => stderr,
    stopping: () => {
      stopping = true;
      active.started.stopping();
    },
    kill: () => {
      stopping = true;
      return active.started.killTree();
    },
  };
}
