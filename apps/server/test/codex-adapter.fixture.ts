import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { SUBAGENT_SESSIONS_CAPABILITY } from '../src/agents/acp/subagent-stream.ts';
import { childEnvironment } from '../src/setup/environment.ts';

interface Message {
  id?: number | string;
  method?: string;
  params?: { update?: Record<string, unknown> };
  result?: Record<string, unknown>;
  error?: { message: string };
}

export interface CodexCall {
  method: string;
  params: Record<string, unknown>;
}

interface AskedQuestion {
  params: Record<string, unknown>;
  answer(result: object): void;
}

export interface CodexAdapter {
  sessionId: string;
  updates: Record<string, unknown>[];
  asked: AskedQuestion[];
  request(method: string, params: object): Promise<Record<string, unknown>>;
  notify(method: string, params: object): void;
  calls(method: string): Promise<CodexCall[]>;
  stop(): Promise<void>;
}

const adapterDir = dirname(
  createRequire(import.meta.url).resolve('@agentclientprotocol/codex-acp/package.json'),
);

export async function startCodexAdapter(env: Record<string, string> = {}): Promise<CodexAdapter> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'spark-codex-adapter-')));
  const codex = join(dir, 'codex');
  const log = join(dir, 'calls.jsonl');
  const fake = join(import.meta.dirname, 'fake-codex-app-server.ts');
  await writeFile(log, '');
  await writeFile(codex, `#!/bin/sh\nexec '${process.execPath}' '${fake}' "$@"\n`);
  await chmod(codex, 0o755);
  const child: ChildProcessWithoutNullStreams = spawn(
    process.execPath,
    [join(adapterDir, 'dist/index.js')],
    {
      env: {
        ...childEnvironment(process.env),
        CODEX_HOME: dir,
        CODEX_PATH: codex,
        FAKE_CODEX_LOG: log,
        ...env,
      },
    },
  );
  child.stderr.resume();
  const waiting = new Map<number, (message: Message) => void>();
  const updates: Record<string, unknown>[] = [];
  const asked: AskedQuestion[] = [];
  const send = (message: object) =>
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line) as Message;
    if (message.method === 'session/update') updates.push(message.params!.update!);
    else if (message.method === undefined) waiting.get(message.id as number)?.(message);
    else if (message.method === 'elicitation/create') {
      const { id, params = {} } = message;
      asked.push({ params, answer: (result) => void send({ id, result }) });
    } else if (message.id !== undefined) send({ id: message.id, result: {} });
  });
  let next = 0;
  const request: CodexAdapter['request'] = (method, params) => {
    next += 1;
    const id = next;
    const reply = new Promise<Record<string, unknown>>((resolve, reject) => {
      waiting.set(id, ({ result, error }) =>
        error ? reject(new Error(error.message)) : resolve(result ?? {}),
      );
    });
    send({ id, method, params });
    return reply;
  };
  await request('initialize', {
    protocolVersion: 1,
    clientCapabilities: {
      elicitation: { form: {} },
      _meta: { jetbrains: { air: { version: 1, capabilities: [SUBAGENT_SESSIONS_CAPABILITY] } } },
    },
  });
  const session = await request('session/new', { cwd: dir, mcpServers: [] });
  return {
    sessionId: String(session.sessionId),
    updates,
    asked,
    request,
    notify: (method, params) => void send({ method, params }),
    calls: async (method) =>
      (await readFile(log, 'utf8'))
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as CodexCall)
        .filter((call) => call.method === method),
    stop: async () => {
      const exited = new Promise((resolve) => child.once('exit', resolve));
      if (child.exitCode === null) {
        child.kill();
        await exited;
      }
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}
