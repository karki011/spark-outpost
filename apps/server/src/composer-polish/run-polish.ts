import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import * as acp from '@agentclientprotocol/sdk/unstable';
import { ProviderError } from '../providers/provider.ts';
import type { SecretStore } from '../setup/secrets.ts';
import type { AgentDefinition, AgentLaunch } from '../agents/acp/agents.ts';
import { startAgentProcess, type AgentProcess } from '../agents/acp/agent-process.ts';
import { agentEnvironment } from '../agents/acp/agent-env.ts';
import { cliEnvironment, type CliLocator } from '../agents/acp/agent-cli.ts';
import { prepareCodexLaunch } from '../agents/acp/codex-launch.ts';
import { findOption } from '../agents/acp/session-config.ts';
import { CLIENT_CAPABILITIES, CLIENT_INFO } from '../agents/acp/client-info.ts';
import { assertProtocolVersion, toProviderError } from '../agents/acp/errors.ts';
import { claudeCliDelivery } from '../agents/acp/cli-version.ts';
import { deleteQuietly } from '../agents/acp/session-open.ts';
import { withCliDelivery } from '../agents/acp/session-request-meta.ts';
import { shareWithAgent } from '../hosted/agent-user.ts';

export const POLISH_TIMEOUT_MS = 120_000;

export interface PolishRunOptions {
  acpV2?: boolean;
  model: string | null;
  signal: AbortSignal;
  launch?: AgentLaunch;
  locateCli?: CliLocator;
  env?: Record<string, string>;
  secrets?: Pick<SecretStore, 'get'>;
  timeoutMs?: number;
}

export interface PolishReply {
  text: string;
  model: string | null;
}

async function chooseModel(
  ctx: acp.ClientContext,
  session: acp.ActiveSession,
  model: string | null,
): Promise<string | null> {
  const option = findOption(session.newSessionResponse.configOptions ?? [], 'model');
  if (!option || model === null) return null;
  await ctx.request(acp.methods.agent.session.setConfigOption, {
    sessionId: session.sessionId,
    configId: option.id,
    value: model,
  });
  return model;
}

async function chooseReadOnlyMode(
  ctx: acp.ClientContext,
  session: acp.ActiveSession,
  definition: AgentDefinition,
): Promise<void> {
  const modes = session.modes?.availableModes ?? [];
  if (!modes.some((mode) => mode.id === definition.askMode)) return;
  await ctx.request(acp.methods.agent.session.setMode, {
    sessionId: session.sessionId,
    modeId: definition.askMode,
  });
}

function stopped(signal: AbortSignal, done: AbortSignal): Promise<never> {
  const promise = new Promise<never>((_, reject) => {
    const fail = () => reject(new ProviderError('Polish stopped.'));
    if (signal.aborted) fail();
    else signal.addEventListener('abort', fail, { once: true, signal: done });
  });
  promise.catch(() => undefined);
  return promise;
}

export function runPolish(
  definition: AgentDefinition,
  prompt: string,
  options: PolishRunOptions,
): Promise<PolishReply> {
  return withReadOnlySession(definition, options, async ({ session, model }) => {
    const [text] = await Promise.all([session.readText(), session.prompt(prompt)]);
    return { text, model };
  });
}

interface ReadOnlySession {
  ctx: acp.ClientContext;
  session: acp.ActiveSession;
  init: acp.InitializeResponse;
  model: string | null;
}

export async function withReadOnlySession<T>(
  definition: AgentDefinition,
  options: PolishRunOptions,
  use: (session: ReadOnlySession) => Promise<T>,
): Promise<T> {
  const workdir = await mkdtemp(join(tmpdir(), 'spark-outpost-polish-'));
  await shareWithAgent(workdir);
  let agent: AgentProcess | null = null;
  const timer = new AbortController();
  try {
    const located = options.launch ? {} : await cliEnvironment(definition, options.locateCli);
    const { cli, profiles } = located.CODEX_PATH
      ? await prepareCodexLaunch(located, workdir, false)
      : { cli: located, profiles: true };
    const env = {
      ...(await agentEnvironment({ ...options, definition, codexProfiles: profiles }, workdir)),
      ...cli,
    };
    const delivery = await claudeCliDelivery(located);
    if (options.signal.aborted) throw new ProviderError('Polish stopped.');
    agent = startAgentProcess(null, options.launch ?? definition.launch(), workdir, env, {
      ownGroup: true,
      acpV2: options.acpV2,
    });
    const running = agent;
    const client = acp
      .client(CLIENT_INFO)
      .onRequest(acp.methods.client.session.requestPermission, () => ({
        outcome: { outcome: 'cancelled' as const },
      }));
    const reply = client.connectWith(running.stream, async (ctx) => {
      const init = await ctx.request<acp.InitializeResponse, acp.InitializeRequest>(
        acp.methods.agent.initialize,
        {
          protocolVersion: acp.PROTOCOL_VERSION,
          clientCapabilities: CLIENT_CAPABILITIES,
          clientInfo: CLIENT_INFO,
        },
      );
      assertProtocolVersion(definition.name, init);
      const session = await ctx
        .buildSession(
          withCliDelivery(
            { cwd: workdir, mcpServers: [], _meta: definition.polishSessionMeta ?? null },
            delivery,
          ),
        )
        .start();
      try {
        await chooseReadOnlyMode(ctx, session, definition);
        const model = await chooseModel(ctx, session, options.model);
        return await use({ ctx, session, init, model });
      } finally {
        session.dispose();
        await deleteQuietly(ctx, init, session.sessionId);
      }
    });
    const timeout = delay(options.timeoutMs ?? POLISH_TIMEOUT_MS, undefined, {
      signal: timer.signal,
    }).then(() => {
      throw new ProviderError(`${definition.name} took too long to polish the draft.`);
    });
    timeout.catch(() => undefined);
    reply.catch(() => undefined);
    return await Promise.race([
      reply,
      running.exited,
      timeout,
      stopped(options.signal, timer.signal),
    ]);
  } catch (error) {
    throw toProviderError(definition.name, error, agent?.stderrTail() ?? '');
  } finally {
    timer.abort();
    await agent?.kill();
    await rm(workdir, { recursive: true, force: true });
  }
}
