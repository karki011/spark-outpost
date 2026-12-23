import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ClaudeAcpAgent } from '@agentclientprotocol/claude-agent-acp/dist/v1/acp-agent.js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

interface Update {
  sessionUpdate: string;
  content?: { text?: string };
  cost?: unknown;
  _meta?: Record<string, unknown>;
}

interface Adapter {
  initialize(params: object): Promise<unknown>;
  newSession(params: object): Promise<{ sessionId: string }>;
  prompt(params: object): Promise<{ stopReason: string }>;
  steer(params: object): Promise<{ outcome: string }>;
  dispose?(): Promise<void>;
}

const Agent = ClaudeAcpAgent as unknown as new (client: object, logger: object) => Adapter;
const CLI = fileURLToPath(new URL('./fixtures/scripted-claude.mjs', import.meta.url));
let home = '';

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'spark-claude-steers-')));
  vi.stubEnv('HOME', home);
  vi.stubEnv('CLAUDE_CONFIG_DIR', join(home, '.claude'));
  vi.stubEnv('CLAUDE_CODE_EXECUTABLE', CLI);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(home, { recursive: true, force: true });
});

async function waitingAfterEachResult(steered: string): Promise<unknown[]> {
  const updates: Update[] = [];
  const quiet = { log: () => undefined, error: () => undefined };
  const client = new Proxy(
    {
      sessionUpdate: async ({ update }: { update: Update }) => void updates.push(update),
    } as Record<string, unknown>,
    { get: (known, name: string) => known[name] ?? (async () => ({})) },
  );
  const agent = new Agent(client, quiet);
  await agent.initialize({ protocolVersion: 1, clientCapabilities: {} });
  const { sessionId } = await agent.newSession({ cwd: home, mcpServers: [] });
  const text = (value: string) => ({ sessionId, prompt: [{ type: 'text', text: value }] });
  const answered = agent.prompt(text('Start'));
  await vi.waitFor(() => expect(updates.some((u) => u.content?.text === 'one')).toBe(true), 10_000);
  expect(await agent.steer(text(steered))).toMatchObject({ outcome: 'injected' });
  await answered;
  await agent.dispose?.();
  return updates
    .filter((update) => update.sessionUpdate === 'usage_update' && update.cost)
    .map((update) => update._meta?.['_spark/waitingSteers']);
}

it('says at each result whether Claude still has a sent message to answer', async () => {
  expect(await waitingAfterEachResult('Any news?')).toEqual([1, 0]);
});

it('says nothing is left when the result answers the sent message as well', async () => {
  expect(await waitingAfterEachResult('FOLD this in')).toEqual([0]);
});
