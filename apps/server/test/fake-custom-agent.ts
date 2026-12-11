import { Readable, Writable } from 'node:stream';
import * as acp from '@agentclientprotocol/sdk/unstable';

type Style = 'kiro' | 'opencode' | 'bare';

const style = (process.env.FAKE_CUSTOM_STYLE ?? 'kiro') as Style;
const effortId = style === 'kiro' ? 'effortLevel' : 'effort';
const modelId = style === 'kiro' ? 'modelName' : 'model';
const calls: string[] = [];
const state: Record<string, string> = {
  [modelId]: 'small',
  [effortId]: 'medium',
  agentMode: 'build',
};
const pending = new Map<string, AbortController>();

function select(id: string, name: string, category: string | null, values: string[]) {
  return {
    id,
    name,
    ...(category ? { category } : {}),
    type: 'select' as const,
    currentValue: state[id]!,
    options: values.map((value) => ({ value, name: value })),
  };
}

function configOptions(): acp.SessionConfigOption[] {
  return [
    select(modelId, 'Model', 'model', ['small', 'large']),
    select(effortId, 'Effort', style === 'bare' ? null : 'thought_level', [
      'low',
      'medium',
      'high',
    ]),
    select('agentMode', 'Mode', 'mode', ['build', 'review', 'read-only', 'ask-every-action']),
  ];
}

function permissionOptions(prompt: string): acp.PermissionOption[] {
  if (prompt.includes('#only-always')) {
    return [
      { optionId: 'remember-allow', name: 'Always allow', kind: 'allow_always' },
      { optionId: 'remember-deny', name: 'Always deny', kind: 'reject_always' },
    ];
  }
  return [
    { optionId: 'remember-allow', name: 'Always allow', kind: 'allow_always' },
    { optionId: 'once-allow', name: 'Allow', kind: 'allow_once' },
    { optionId: 'once-deny', name: 'Deny', kind: 'reject_once' },
  ];
}

function describeOutcome(response: acp.RequestPermissionResponse): string {
  return response.outcome.outcome === 'selected' ? response.outcome.optionId : 'cancelled';
}

async function promptTurn(
  ctx: { client: acp.AgentContext; params: acp.PromptRequest },
  signal: AbortSignal,
): Promise<string> {
  const prompt = ctx.params.prompt
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join('');
  const parts = [`calls=${calls.join(',')}`, `mode=${state.agentMode}`];
  parts.push(`echo=${process.env.FAKE_CUSTOM_ECHO ?? ''}`, `token=${process.env.FAKE_TOKEN ?? ''}`);
  if (prompt.includes('#permission')) {
    const asked: Promise<acp.RequestPermissionResponse> = ctx.client.request(
      acp.methods.client.session.requestPermission,
      {
        sessionId: ctx.params.sessionId,
        toolCall: {
          toolCallId: 'tool-1',
          title: 'Run make',
          kind: 'execute',
          rawInput: { command: 'make' },
        },
        options: permissionOptions(prompt),
      },
    );
    const aborted = new Promise<never>((_, reject) =>
      signal.addEventListener('abort', () => reject(new Error('stopped'))),
    );
    parts.push(`answer=${describeOutcome(await Promise.race([asked, aborted]))}`);
  }
  return parts.join(' ');
}

acp
  .agent({ name: 'fake-custom-agent' })
  .onRequest(acp.methods.agent.initialize, () => ({
    protocolVersion: acp.PROTOCOL_VERSION,
    agentCapabilities: { loadSession: false },
    agentInfo: { name: 'fake-custom', version: '0.1.0' },
    authMethods: [
      { id: 'login', name: 'Log in', type: 'terminal' as const, args: ['login'] },
      { id: 'agent-login', name: 'Agent login' },
    ],
  }))
  .onRequest(acp.methods.agent.session.new, () => {
    if (process.env.FAKE_CUSTOM_SIGNED_OUT) throw acp.RequestError.authRequired();
    calls.push('new');
    return { sessionId: 'custom-session', configOptions: configOptions() };
  })
  .onRequest(acp.methods.agent.session.setMode, (ctx) => {
    calls.push(`setMode:${ctx.params.modeId}`);
    state.agentMode = ctx.params.modeId;
    return {};
  })
  .onRequest(acp.methods.agent.session.setConfigOption, (ctx) => {
    const { configId, value } = ctx.params as { configId: string; value: string };
    calls.push(`set:${configId}=${value}`);
    state[configId] = value;
    return { configOptions: configOptions() };
  })
  .onRequest(acp.methods.agent.session.prompt, async (ctx) => {
    const controller = new AbortController();
    pending.set(ctx.params.sessionId, controller);
    try {
      const text = await promptTurn(ctx, controller.signal);
      await ctx.client.notify(acp.methods.client.session.update, {
        sessionId: ctx.params.sessionId,
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
      });
      return { stopReason: 'end_turn' as const };
    } catch {
      return { stopReason: 'cancelled' as const };
    }
  })
  .onNotification(acp.methods.agent.session.cancel, (ctx) => {
    pending.get(ctx.params.sessionId)?.abort();
  })
  .connect(
    acp.ndJsonStream(
      Writable.toWeb(process.stdout),
      Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>,
    ),
  );
