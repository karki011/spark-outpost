import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach } from 'vitest';
import type { SparkSessionPrefs } from '@spark-outpost/contracts';
import { createAcpProvider } from '../src/agents/acp/acp-provider.ts';
import type { AgentDefinition } from '../src/agents/acp/agents.ts';
import type { IdleAgents } from '../src/agents/acp/idle-agents.ts';
import { childEnvironment } from '../src/setup/environment.ts';
import type {
  AgentSettings,
  PermissionGate,
  Provider,
  ProviderOutput,
  SessionTarget,
  StoredSession,
} from '../src/providers/provider.ts';
import type { SparkToolsAccess } from '../src/agents/acp/spark-tools.ts';
import type { SparkScope } from '../src/spark-mcp/deps.ts';
import type { SparkGrant } from '../src/spark-mcp/host.ts';
import { FAKE_AGENT_MODES } from './fake-agent-modes.ts';
import { FAKE_ACP_LAUNCH as launch, replyText } from './fake-acp-support.ts';
import { sessionOf } from './live-session-support.ts';

export const store = mkdtempSync(join(tmpdir(), 'fake-acp-live-'));
afterAll(() => rmSync(store, { recursive: true, force: true }));

const CAPABILITIES = { resume: {}, close: {} };
const settings: AgentSettings = { method: 'cli', model: null, modelLabel: null, effort: null };
const providers: Provider[] = [];

export function sparkToolsOffering(offered: () => string): SparkToolsAccess {
  const grant = async (): Promise<SparkGrant> => ({
    url: 'http://127.0.0.1:9/mcp',
    token: 'token',
    offered: offered(),
    revoke: () => undefined,
  });
  return { grant, rebind: grant, browser: false };
}

export function providerFor(
  base: AgentDefinition,
  log: string,
  liveIdleMs?: number,
  sparkTools?: SparkToolsAccess,
  idleAgents?: IdleAgents,
): Provider {
  const provider = createAcpProvider({
    definition: { ...base, name: 'Fake', ...FAKE_AGENT_MODES },
    launch,
    ...(sparkTools ? { sparkTools } : {}),
    cancelGraceMs: 2_000,
    ...(liveIdleMs ? { liveIdleMs } : {}),
    ...(idleAgents ? { idleAgents } : {}),
    env: {
      ...childEnvironment(process.env),
      FAKE_ACP_SESSION_STORE: store,
      FAKE_ACP_SESSION_CAPABILITIES: JSON.stringify(CAPABILITIES),
      FAKE_ACP_METHOD_LOG: log,
      FAKE_ACP_BACKGROUND_MS: '200',
    },
  });
  providers.push(provider);
  return provider;
}

afterEach(async () => {
  await Promise.all(providers.splice(0).map((provider) => provider.sessions?.closeAll()));
});

export interface Chat {
  provider: Provider;
  conversationId: string;
  workdir: string;
  session: SessionTarget['resume'];
}

export function chat(provider: Provider): Chat {
  return {
    provider,
    conversationId: crypto.randomUUID(),
    workdir: mkdtempSync(join(store, 'chat-')),
    session: null,
  };
}

export interface Send {
  acpV2?: boolean;
  prompt?: string;
  mode?: string;
  continuation?: boolean;
  plansFirst?: boolean;
  compacts?: boolean;
  approvals?: PermissionGate;
  project?: string;
  publishes?: boolean;
  signal?: AbortSignal;
  onOutput?: (output: ProviderOutput) => void;
  sparkScope?: SparkScope;
  spark?: SparkSessionPrefs;
}

function afterTurn(
  before: StoredSession | null,
  opened: StoredSession | null,
  end: 'finished' | 'stopped' | 'compacted',
): StoredSession | null {
  if (!opened || before?.sessionId !== opened.sessionId) return opened ?? before;
  const told = opened.promptHash ?? before.promptHash;
  const afterStop = told === before.promptHash ? told : undefined;
  const promptHash = { finished: told, stopped: afterStop, compacted: before.promptHash }[end];
  const { sessionId, cwd, additionalDirectories } = opened;
  return { sessionId, cwd, additionalDirectories, ...(promptHash ? { promptHash } : {}) };
}

export async function send(target: Chat, send: Send = {}) {
  const outputs: ProviderOutput[] = [];
  for await (const output of target.provider.run({
    prompt: send.prompt ?? 'hello',
    ...(send.acpV2 !== undefined ? { acpV2: send.acpV2 } : {}),
    history: [],
    settings: { ...settings, mode: send.mode ?? null },
    signal: send.signal ?? new AbortController().signal,
    session: {
      workdir: target.workdir,
      resume: target.session,
      freshReason: null,
      ...(send.compacts ? { skipsInstructionsNote: true } : {}),
    },
    ...(send.compacts
      ? {}
      : {
          live: {
            conversationId: target.conversationId,
            ...(send.continuation ? { continuation: true } : {}),
          },
        }),
    ...(send.plansFirst ? { plansFirst: true } : {}),
    ...(send.approvals ? { approvals: send.approvals } : {}),
    ...(send.sparkScope ? { sparkScope: send.sparkScope } : {}),
    ...(send.spark ? { spark: send.spark } : {}),
    ...(send.project ? { projectRoots: [send.project], mode: 'do' as const } : {}),
    ...(send.publishes === undefined ? {} : { changesProject: true, publishes: send.publishes }),
  })) {
    outputs.push(output);
    send.onOutput?.(output);
  }
  const stopped = send.signal?.aborted ? 'stopped' : 'finished';
  const end = send.compacts ? 'compacted' : stopped;
  target.session = afterTurn(target.session, sessionOf(outputs), end);
  return { outputs, text: replyText(outputs) };
}
