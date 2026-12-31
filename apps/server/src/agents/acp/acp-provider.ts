import { setTimeout as delay } from 'node:timers/promises';
import type { SecretStore } from '../../setup/secrets.ts';
import type { McpBearer } from '../../mcp/launch.ts';
import {
  ProviderError,
  type Provider,
  type ProviderOutput,
  type ProviderTurn,
} from '../../providers/provider.ts';
import type { AgentDefinition, AgentLaunch } from './agents.ts';
import { AgentExitedError, type AgentProcess } from './agent-process.ts';
import type { CliLocator } from './agent-cli.ts';
import type { LoginShellEnv } from './agent-env.ts';
import { codexConfigFailed } from './codex-launch.ts';
import { openSparkTools, type SparkToolsAccess } from './spark-tools.ts';
import { Channel } from './channel.ts';
import { exitCause, type SignInCheck } from './exit-cause.ts';
import { failureError, namesCause } from './errors.ts';
import { asReported } from './reported-output.ts';
import { createTurnMapper, type TurnMapper } from './subagent-updates.ts';
import type { IdleAgents } from './idle-agents.ts';
import { createLivePool, type LivePool } from './live-connections.ts';
import type { LiveConnection } from './live-connection.ts';
import { liveTools } from './live-tools.ts';
import { discardScratch, planLaunch, spawnConnection, type LaunchPlan } from './turn-launch.ts';
import { converse } from './turn-converse.ts';
import { keepLive, liveReuse, releaseReserved } from './live-turn.ts';
import { createPilotWarm } from './pilot-warm.ts';
import { finishTurn } from './turn-finish.ts';

export const LOST_CYCLE =
  'The agent stopped before Spark could record what it did on its own. Send a message to pick up from there.';
export interface AcpProviderOptions {
  definition: AgentDefinition;
  launch?: AgentLaunch;
  locateCli?: CliLocator;
  env?: Record<string, string>;
  loginEnv?: LoginShellEnv;
  secrets?: Pick<SecretStore, 'get'>;
  mcpBearer?: McpBearer;
  cancelGraceMs?: number;
  sparkTools?: SparkToolsAccess;
  signedIn?: SignInCheck;
  liveIdleMs?: number;
  idleAgents?: IdleAgents;
  writeUpMs?: number;
  holdCeilingMs?: number;
  customAgentLaunch?: (agentId: string | null) => Promise<AgentLaunch & { agentName?: string }>;
}

const DEFAULT_CANCEL_GRACE_MS = 5_000;
const EXIT_WAIT_MS = 500;

export function createAcpProvider(options: AcpProviderOptions): Provider {
  const pool = createLivePool(options.liveIdleMs, options.idleAgents);
  const warm = createPilotWarm(options.liveIdleMs);
  return {
    name: options.definition.id,
    run: (turn) => runTurn(options, pool, turn, warm),
    sessions: {
      ...pool,
      currentPilot: warm.currentPilot,
      discardPilot: warm.discardPilot,
      conversations: () => [...new Set([...pool.conversations(), ...warm.conversations()])],
      workdirs: () => [...pool.workdirs(), ...warm.workdirs()],
      async close(id) {
        await Promise.all([pool.close(id), warm.clear(id)]);
      },
      async closeAll() {
        await Promise.all([pool.closeAll(), warm.shutdown()]);
      },
    },
  };
}

async function* runTurn(
  options: AcpProviderOptions,
  pool: LivePool,
  turn: ProviderTurn,
  warm: ReturnType<typeof createPilotWarm>,
) {
  if (turn.settings.method === 'api_key' && !options.definition.keyEnvironment) {
    throw new ProviderError(
      `Chats through a ${options.definition.name} API key aren't supported yet. Reconnect ${options.definition.name} with the local CLI.`,
    );
  }
  const scope = turn.sparkScope;
  if (scope?.pilot && scope.pilotRoute?.intent === 'read_app' && scope.pilotRoute.titles) {
    if (!options.sparkTools?.pilotTitles)
      throw new ProviderError('Pilot needs the Spark desktop app.');
    for await (const delta of options.sparkTools.pilotTitles(scope, turn.signal)) {
      const output = { kind: 'text_delta' as const, delta };
      turn.observe?.(output);
      yield output;
    }
    return;
  }
  if (scope?.pilot && scope.pilotRoute?.intent === 'open_app') {
    if (!options.sparkTools?.openPilotApp)
      throw new ProviderError('Pilot needs the Spark desktop app.');
    const delta = await options.sparkTools.openPilotApp(scope, turn.signal);
    turn.signal.throwIfAborted();
    const output = { kind: 'text_delta' as const, delta };
    turn.observe?.(output);
    yield output;
    return;
  }
  const channel = new Channel<ProviderOutput>(turn.observe);
  const turnOptions = await withAgentLaunch(options, turn);
  const abort = new AbortController();
  const forwardAbort = () => abort.abort();
  turn.signal.addEventListener('abort', forwardAbort, { once: true });
  if (turn.signal.aborted) abort.abort();
  const session = runSession(turnOptions, pool, turn, abort.signal, channel, false, warm);
  try {
    yield* channel;
  } finally {
    turn.signal.removeEventListener('abort', forwardAbort);
    abort.abort();
    await session;
  }
}

async function withAgentLaunch(
  options: AcpProviderOptions,
  turn: ProviderTurn,
): Promise<AcpProviderOptions> {
  if (options.definition.id !== 'acp' || options.launch || !options.customAgentLaunch) {
    return options;
  }
  const { agentName, ...launch } = await options.customAgentLaunch(turn.acpAgentId ?? null);
  const definition = agentName ? { ...options.definition, name: agentName } : options.definition;
  return { ...options, definition, launch };
}

async function connect(
  options: AcpProviderOptions,
  pool: LivePool,
  turn: ProviderTurn,
  plan: LaunchPlan,
  legacyPermissions: boolean,
  push: (outputs: ProviderOutput[]) => void,
  mapper: TurnMapper,
) {
  const reuse = await liveReuse(options, pool, turn, plan);
  if (reuse) {
    await discardScratch(plan).catch((error: unknown) => {
      releaseReserved(reuse.connection);
      throw error;
    });
    return reuse;
  }
  const tools = await openSparkTools(options.sparkTools, turn.sparkScope, plan.workspace.spark);
  try {
    const spawned = await spawnConnection(options, turn, plan, tools, legacyPermissions);
    spawned.connection.tools = tools ? liveTools(tools) : null;
    for (const note of spawned.notes) push(mapper.note(note));
    return { connection: spawned.connection, tools };
  } catch (error) {
    tools?.grant.revoke();
    throw error;
  }
}

async function runSession(
  options: AcpProviderOptions,
  pool: LivePool,
  turn: ProviderTurn,
  signal: AbortSignal,
  channel: Channel<ProviderOutput>,
  legacyPermissions: boolean,
  warm: ReturnType<typeof createPilotWarm>,
): Promise<void> {
  const { definition } = options;
  const mapper = createTurnMapper(definition.name, definition.longContext === true);
  const push = (outputs: ProviderOutput[]) =>
    outputs.forEach((output) => channel.push(asReported(definition, output)));
  let connection: LiveConnection | null = null;
  let agent: AgentProcess | null = null;
  let kept = false;
  let finished = false;
  let retryWithoutProfiles = false;
  let graceTimer: NodeJS.Timeout | null = null;
  const onAbort = () => {
    agent?.stopping();
    graceTimer = setTimeout(
      () => void agent?.kill(),
      options.cancelGraceMs ?? DEFAULT_CANCEL_GRACE_MS,
    );
  };
  if (signal.aborted) onAbort();
  else signal.addEventListener('abort', onAbort, { once: true });
  try {
    if (turn.live?.continuation && !pool.get(turn.live.conversationId)?.opened()) {
      channel.close(new ProviderError(LOST_CYCLE));
      return;
    }
    const plan = await planLaunch(options, turn, legacyPermissions);
    turn.clock?.mark('launch plan');
    const warmed = await warm.take(options, turn, plan);
    const connected =
      warmed ?? (await connect(options, pool, turn, plan, legacyPermissions, push, mapper));
    connection = connected.connection;
    if (warmed) turn.clock?.mark('persistent Pilot');
    agent = connection.agent;
    turn.clock?.mark(connection.opened() ? 'live session' : 'agent process');
    const conversing = converse({
      connection,
      definition,
      workspace: plan.workspace,
      turn: warmed
        ? { ...turn, turnPreamble: [turn.preamble, turn.turnPreamble].filter(Boolean).join('\n\n') }
        : turn,
      signal,
      mapper,
      push,
      tools: connected.tools,
      earlierClosed: turn.live ? pool.closing(turn.live.conversationId) : null,
      ...(options.writeUpMs === undefined ? {} : { writeUpMs: options.writeUpMs }),
      ...(options.holdCeilingMs === undefined ? {} : { holdCeilingMs: options.holdCeilingMs }),
    });
    releaseReserved(connection);
    const stopReason = await Promise.race([conversing, connection.agent.exited]);
    if (stopReason === 'end_turn' && !signal.aborted) turn.inbox?.ended?.();
    finishTurn(definition, turn, stopReason, mapper, push);
    finished = true;
    kept =
      stopReason === 'end_turn' &&
      !signal.aborted &&
      !legacyPermissions &&
      warm.keep(options, turn, plan, connection);
    if (!kept) kept = await keepLive(options, pool, turn, connection, stopReason, signal);
    channel.close();
  } catch (error) {
    const cause = signal.aborted || !agent ? error : await exitOr(agent, error);
    const tail = agent?.stderrTail() ?? '';
    retryWithoutProfiles =
      !signal.aborted &&
      definition.repoStyle === 'codex' &&
      !legacyPermissions &&
      !mapper.repliedWithText() &&
      !mapper.didWork() &&
      codexConfigFailed(cause, tail);
    if (!retryWithoutProfiles) {
      push(mapper.finish(true));
      const reported = cause instanceof ProviderError ? null : mapper.failure();
      if (signal.aborted) channel.close();
      else if (reported) channel.close(failureError(definition.name, reported));
      else channel.close(await exitCause(definition.name, cause, tail, turn, options.signedIn));
    }
  } finally {
    signal.removeEventListener('abort', onAbort);
    if (graceTimer) clearTimeout(graceTimer);
    if (connection && !kept) await endConnection(connection, turn, finished && !signal.aborted);
  }
  if (retryWithoutProfiles) await runSession(options, pool, turn, signal, channel, true, warm);
}

async function endConnection(
  connection: LiveConnection,
  turn: ProviderTurn,
  settled: boolean,
): Promise<void> {
  if (turn.session === undefined) await connection.discard();
  else if (settled) await connection.close();
  else await connection.kill();
}

async function exitOr(agent: AgentProcess, error: unknown): Promise<unknown> {
  if (namesCause(error)) return error;
  const exit = await Promise.race([
    agent.exited.catch((reason: unknown) => reason),
    delay(EXIT_WAIT_MS).then(() => null),
  ]);
  return exit instanceof AgentExitedError ? exit : error;
}
