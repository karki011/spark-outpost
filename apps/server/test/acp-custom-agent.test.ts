import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAcpProvider } from '../src/agents/acp/acp-provider.ts';
import { agentDefinitions, type AgentLaunch } from '../src/agents/acp/agents.ts';
import type { ApprovalRequest } from '../src/approvals/decide.ts';
import type {
  AgentSettings,
  GateAnswer,
  PermissionGate,
  ProviderOutput,
} from '../src/providers/provider.ts';
import { FAKE_AGENT_MODES } from './fake-agent-modes.ts';
import { replyText } from './fake-acp-support.ts';

const FIXTURE = join(import.meta.dirname, 'fake-custom-agent.ts');
const AGENT_ID = '0198c0de-0000-7000-8000-00000000a11d';
let root: string;

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'spark-custom-agent-')));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

function fixtureLaunch(env: Record<string, string> = {}): AgentLaunch {
  return { command: process.execPath, args: [FIXTURE], env };
}

function customProvider(env: Record<string, string> = {}, asked: (string | null)[] = []) {
  return createAcpProvider({
    definition: agentDefinitions.acp,
    customAgentLaunch: async (agentId) => {
      asked.push(agentId);
      return fixtureLaunch(env);
    },
    cancelGraceMs: 2_000,
  });
}

type Answer = (request: ApprovalRequest, signal: AbortSignal) => Promise<GateAnswer>;

function gate(answer: Answer) {
  const requests: ApprovalRequest[] = [];
  const stub: PermissionGate = {
    review: (request, signal) => {
      requests.push(request);
      return answer(request, signal);
    },
  };
  return { stub, requests };
}

const pick =
  (kind: string): Answer =>
  async (request) => ({
    outcome: 'selected',
    optionId: request.options.find((option) => option.kind === kind)?.optionId ?? 'none',
    allowed: kind.startsWith('allow'),
    note: `Picked ${kind}`,
  });

const SETTINGS: AgentSettings = { method: null, model: null, modelLabel: null, effort: null };

async function run(
  provider: ReturnType<typeof customProvider>,
  prompt: string,
  options: { settings?: Partial<AgentSettings>; approvals?: PermissionGate } = {},
  controller = new AbortController(),
) {
  const outputs: ProviderOutput[] = [];
  let error: unknown = null;
  try {
    for await (const output of provider.run({
      prompt,
      history: [],
      settings: { ...SETTINGS, ...options.settings },
      acpAgentId: AGENT_ID,
      projectRoots: [root],
      signal: controller.signal,
      mode: 'do',
      approvals: options.approvals ?? gate(pick('allow_once')).stub,
    })) {
      outputs.push(output);
    }
  } catch (caught) {
    error = caught;
  }
  return { outputs, error, text: replyText(outputs) };
}

function settled(outputs: readonly ProviderOutput[]) {
  return outputs.find((output) => output.kind === 'session_settings');
}

describe('custom agent launch', () => {
  it('starts the saved agent of the run with its environment', async () => {
    const asked: (string | null)[] = [];
    const provider = customProvider({ FAKE_CUSTOM_ECHO: 'hello', FAKE_TOKEN: 'kept' }, asked);

    const { text, error } = await run(provider, 'hi');

    expect(error).toBeNull();
    expect(asked).toEqual([AGENT_ID]);
    expect(text).toContain('echo=hello');
    expect(text).toContain('token=kept');
  });

  it('names the user’s agent, not "Custom agent", when it fails', async () => {
    const provider = createAcpProvider({
      definition: agentDefinitions.acp,
      customAgentLaunch: async () => ({
        ...fixtureLaunch({ FAKE_CUSTOM_SIGNED_OUT: '1' }),
        agentName: 'Gemini',
      }),
      cancelGraceMs: 2_000,
    });

    const { error } = await run(provider, 'hi');

    expect((error as Error).message).toMatch(/^Gemini /);
    expect((error as Error).message).not.toContain('Custom agent');
  });

  it('fails the turn with the launcher’s reason when the agent is gone', async () => {
    const provider = createAcpProvider({
      definition: agentDefinitions.acp,
      customAgentLaunch: async () => {
        throw new Error('This chat’s agent was removed. Pick another agent.');
      },
    });

    const { error } = await run(provider, 'hi');

    expect((error as Error).message).toContain('was removed');
  });
});

describe('custom agent options by category', () => {
  it('finds Kiro-style options by category, not by id', async () => {
    const { text, outputs } = await run(customProvider({ FAKE_CUSTOM_STYLE: 'kiro' }), 'hi', {
      settings: { model: 'large', effort: 'high' },
    });

    expect(text).toContain('set:modelName=large');
    expect(text).toContain('set:effortLevel=high');
    expect(settled(outputs)).toMatchObject({ model: 'large', effort: 'high' });
  });

  it('finds OpenCode-style options by category', async () => {
    const { text, outputs } = await run(customProvider({ FAKE_CUSTOM_STYLE: 'opencode' }), 'hi', {
      settings: { model: 'large', effort: 'low' },
    });

    expect(text).toContain('set:model=large');
    expect(text).toContain('set:effort=low');
    expect(settled(outputs)).toMatchObject({ model: 'large', effort: 'low' });
  });

  it('chats with an agent that reports no models or modes', async () => {
    const { text, error } = await run(customProvider({ FAKE_CUSTOM_STYLE: 'plain' }), 'hi');

    expect(error).toBeNull();
    expect(text).toContain('calls=new');
  });

  it('never picks an option by its id when the agent gave it no category', async () => {
    const { text } = await run(customProvider({ FAKE_CUSTOM_STYLE: 'bare' }), 'hi', {
      settings: { effort: 'high' },
    });

    expect(text).not.toContain('set:effort=');
  });
});

describe('custom agent modes', () => {
  it('keeps the agent’s current mode when none was picked', async () => {
    const { text } = await run(customProvider(), 'hi');

    expect(text).not.toContain('setMode');
    expect(text).toContain('mode=build');
  });

  it('applies a picked mode the agent offers', async () => {
    const { text } = await run(customProvider(), 'hi', { settings: { mode: 'review' } });

    expect(text).toContain('mode=review');
  });

  it('keeps the current mode with a note when the picked one is not offered', async () => {
    const { text, outputs, error } = await run(customProvider(), 'hi', {
      settings: { mode: 'yolo' },
    });

    expect(error).toBeNull();
    expect(text).toContain('mode=build');
    expect(JSON.stringify(outputs)).toContain('keeping its current mode');
  });
});

describe('custom agent permission answers', () => {
  it('shows only the one-time options and answers with the agent’s own option id', async () => {
    const asked = gate(pick('allow_once'));

    const { text } = await run(customProvider(), '#permission', { approvals: asked.stub });

    expect(asked.requests[0]!.options.map((option) => option.kind)).toEqual([
      'allow_once',
      'reject_once',
    ]);
    expect(text).toContain('answer=once-allow');
  });

  it('never sends a persistent option back, even if one is picked', async () => {
    const asked = gate(async () => ({
      outcome: 'selected',
      optionId: 'remember-allow',
      allowed: true,
      note: 'Picked always',
    }));

    const { text } = await run(customProvider(), '#permission', { approvals: asked.stub });

    expect(text).toContain('answer=cancelled');
  });

  it('declines without a card when only persistent options are offered', async () => {
    const asked = gate(pick('allow_always'));

    const { text, outputs } = await run(customProvider(), '#permission #only-always', {
      approvals: asked.stub,
    });

    expect(asked.requests).toEqual([]);
    expect(text).toContain('answer=cancelled');
    expect(JSON.stringify(outputs)).toContain('only offered to remember the answer');
  });

  it('answers a waiting request cancelled when the turn is stopped', async () => {
    const controller = new AbortController();
    const asked = gate(
      (_request, signal) =>
        new Promise((resolve) => {
          controller.abort();
          signal.addEventListener('abort', () =>
            resolve({ outcome: 'cancelled', note: 'Cancelled: Run make (stopped)' }),
          );
        }),
    );

    const { error } = await run(
      customProvider(),
      '#permission',
      { approvals: asked.stub },
      controller,
    );

    expect(error).toBeNull();
    expect(asked.requests).toHaveLength(1);
  });
});

describe('gated providers keep today’s behaviour', () => {
  const claude = createAcpProvider({
    definition: { ...agentDefinitions.claude, name: 'Fake', ...FAKE_AGENT_MODES },
    launch: fixtureLaunch(),
    cancelGraceMs: 2_000,
  });

  it('still offers and passes through a persistent option for Claude', async () => {
    const asked = gate(pick('allow_always'));

    const { text } = await run(claude, '#permission', { approvals: asked.stub });

    expect(asked.requests[0]!.options.map((option) => option.kind)).toEqual([
      'allow_always',
      'allow_once',
      'reject_once',
    ]);
    expect(text).toContain('answer=remember-allow');
  });

  it('still matches an uncategorized effort option by id for Claude', async () => {
    const bare = createAcpProvider({
      definition: { ...agentDefinitions.claude, name: 'Fake', ...FAKE_AGENT_MODES },
      launch: fixtureLaunch({ FAKE_CUSTOM_STYLE: 'bare' }),
      cancelGraceMs: 2_000,
    });

    const { text } = await run(bare, 'hi', { settings: { effort: 'high' } });

    expect(text).toContain('set:effort=high');
  });

  it('still offers and passes through a persistent option for Codex', async () => {
    const codex = createAcpProvider({
      definition: { ...agentDefinitions.codex, name: 'Fake', ...FAKE_AGENT_MODES },
      launch: fixtureLaunch(),
      cancelGraceMs: 2_000,
    });
    const asked = gate(pick('allow_always'));

    const { text } = await run(codex, '#permission', { approvals: asked.stub });

    expect(asked.requests[0]!.options.map((option) => option.kind)).toContain('allow_always');
    expect(text).toContain('answer=remember-allow');
  });

  it('still switches Claude to its own Do mode', async () => {
    const { text } = await run(claude, 'hi');

    expect(text).toContain('set:agentMode=ask-every-action');
  });
});
