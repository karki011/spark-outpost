import { fastOptionOf } from './fast-option.ts';
import * as acp from '@agentclientprotocol/sdk/unstable';
import { pluginCommandNames } from '../../agent-config/user-plugins/parse.ts';
import { ProviderError, type ProviderOutput, type ProviderTurn } from '../../providers/provider.ts';
import { createAttachmentFolder, type AttachmentFolder } from './attachment-files.ts';
import { agentInfoOutputs } from './agent-info.ts';
import type { AgentDefinition } from './agents.ts';
import { applySessionSettings, modeName, settingsOutputs } from './apply-settings.ts';
import { CLIENT_INFO, turnCapabilities } from './client-info.ts';
import { createCommandTracker } from './command-output.ts';
import { createSubagentCommandTracker } from './subagent-commands.ts';
import {
  commandFirstBlocks,
  commandPreamble,
  contextSteps,
  conversationBlocks,
  followUpBlocks,
  commandFirstSupport,
  promptSupport,
  promptText,
  TEXT_ONLY,
} from './conversation-prompt.ts';
import { assertProtocolVersion } from './errors.ts';
import { firstWords, needsFirstWords } from './first-words.ts';
import type { LiveConnection } from './live-connection.ts';
import { watchRanModel } from './ran-model.ts';
import {
  carriesChangedInstructions,
  keepsFirstPrompt,
  sessionPromptText,
  withChangedInstructions,
} from './session-prompt.ts';
import { withCodexSpark } from './spark-instructions.ts';
import { modeAllowed, modeWish, switchMode } from './session-modes.ts';
import {
  afterOpening,
  openSession,
  sessionNote,
  sessionOutput,
  type OpenedSession,
} from './session-open.ts';
import { withPermissionRules, withSparkFloor } from './repo-session.ts';
import { newSessionRequest, type SessionRequestPlan } from './session-request.ts';
import { extraRoots, sessionMeta } from './session-start.ts';
import { slashPrompt } from './slash-commands.ts';
import { sparkReadDirs, withClaudeSpark } from './spark-instructions.ts';
import { sparkAcpServer, type SparkTools } from './spark-tools.ts';
import { attachSteering, steeringSupported } from './steering.ts';
import type { TurnMapper } from './subagent-updates.ts';
import { turnGates, turnHandlers, type TurnGates } from './turn-handlers.ts';
import type { Workspace } from './turn-launch.ts';
import { nameSession, type SessionName } from './session-name.ts';
import { assertSignedIn } from './auth-status.ts';
import { createOpenAsks } from './open-asks.ts';
import { createPromptSent } from './prompt-sent.ts';
import { createRequestLog, runPrompts } from './turn-loop.ts';
import { stopTasksOnRequest } from './task-stop.ts';
import type { TurnStop } from './turn-stop.ts';
import { createTurnTokens } from './turn-tokens.ts';
import { updateSink } from './update-sink.ts';
import { completedCompactions, markToldCompactions } from './compaction-lines.ts';
import { createWebReadWatch } from './web-reads.ts';

export interface TurnContext {
  connection: LiveConnection;
  definition: AgentDefinition;
  workspace: Workspace;
  turn: ProviderTurn;
  signal: AbortSignal;
  mapper: TurnMapper;
  push: (outputs: ProviderOutput[]) => void;
  tools: SparkTools | null;
  earlierClosed?: Promise<void> | null;
  writeUpMs?: number;
  holdCeilingMs?: number;
}

interface SessionStart {
  init: acp.InitializeResponse;
  opened: OpenedSession;
  request: acp.NewSessionRequest;
  notes: string[];
  name: SessionName | null;
}

function sessionRequest(
  context: TurnContext,
  gates: TurnGates,
  init: acp.InitializeResponse,
): SessionRequestPlan {
  const { connection, definition, workspace, turn, tools } = context;
  const { policy } = workspace;
  const spark = sparkAcpServer(tools, definition, init);
  const claude = withClaudeSpark(
    withSparkFloor(
      withPermissionRules(workspace.repo?.claude ?? null, workspace.rules),
      workspace.floor,
    ),
    turn.spark,
    policy !== null,
    spark && workspace.spark
      ? { ...workspace.spark, prChecks: tools?.grant.prChecks === true }
      : null,
  );
  return newSessionRequest({
    agentName: definition.name,
    cwd: workspace.cwd,
    extraRoots: extraRoots(policy),
    meta: sessionMeta(definition, policy, gates.doing !== null, claude, turn),
    init,
    mcpServers: workspace.mcpServers,
    spark,
    cliDelivery: connection.cliDelivery,
  });
}

function standingInstructions(
  context: TurnContext,
  gates: TurnGates,
  init: acp.InitializeResponse,
): string {
  const { definition, workspace, turn } = context;
  if (turn.live?.continuation) return '';
  if (definition.repoStyle !== 'codex') {
    return sessionPromptText(sessionRequest(context, gates, init).request);
  }
  const codex = withCodexSpark(workspace.repo?.codex ?? null, turn.spark, workspace.spark);
  return codex?.developerInstructions ?? '';
}

async function startSession(context: TurnContext, gates: TurnGates): Promise<SessionStart> {
  const { connection, definition, workspace, turn, signal } = context;
  const { ctx } = connection;
  const { policy } = workspace;
  const init = await ctx.request<acp.InitializeResponse, acp.InitializeRequest>(
    acp.methods.agent.initialize,
    {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: turnCapabilities(policy !== null, gates.doing !== null),
      clientInfo: CLIENT_INFO,
    },
  );
  assertProtocolVersion(definition.name, init);
  turn.clock?.mark('initialize');
  await assertSignedIn(ctx, init, definition.name);
  turn.clock?.mark('sign-in check');
  if (context.earlierClosed) {
    await context.earlierClosed;
    turn.clock?.mark('earlier session closed');
  }
  const plan = sessionRequest(context, gates, init);
  const opened = await openSession(
    ctx,
    plan.request,
    init,
    turn.session?.resume ?? null,
    workspace.replay,
    signal,
  );
  turn.clock?.mark(opened.continued ? 'session resumed' : 'session opened');
  const stored = opened.continued ? (turn.session?.resume?.title ?? null) : null;
  const name = stored ? { requested: stored, stored } : null;
  connection.attach({ init, session: opened.session, request: plan.request, name });
  return { init, opened, request: plan.request, notes: plan.notes, name };
}

function liveSession(connection: LiveConnection): SessionStart {
  const live = connection.opened()!;
  return {
    init: live.init,
    opened: { session: live.session, continued: true, freshReason: null, live: true },
    request: live.request,
    notes: [],
    name: live.name ?? null,
  };
}

export async function converse(context: TurnContext): Promise<TurnStop> {
  const { connection, definition, workspace, turn, signal, mapper, push } = context;
  const { policy } = workspace;
  const gates = turnGates(
    policy,
    workspace.cwd,
    workspace.changing,
    turn,
    signal,
    mapper,
    push,
    definition.cli,
  );
  const requests = createRequestLog();
  const asks = createOpenAsks();
  const folder = createAttachmentFolder(policy !== null);
  const prompted = createPromptSent(definition.name, turn.clock);
  const handlers = turnHandlers({
    definition,
    policy,
    gates,
    signal,
    mapper,
    requests,
    push,
    audit: prompted.watching(workspace.replay.observer),
    attachedFiles: () => folder.files(),
  });
  const unbind = connection.bind(asks.watch(handlers));
  try {
    const started = connection.opened()
      ? liveSession(connection)
      : await startSession(context, gates);
    const { init, opened, request: newSession } = started;
    const version = connection.agent.stream.wireVersion ?? init.protocolVersion;
    if (version === 1 || version === 2) turn.clock?.negotiated?.(version);
    const { session, continued } = opened;
    const support = promptSupport(init, definition.cli === 'claude');
    if (!support.image && turn.attachments?.some((attachment) => attachment.kind === 'image')) {
      throw new ProviderError(
        `${definition.name} can't read images. Remove the image and try again.`,
      );
    }
    const name = await nameSession(
      connection.ctx,
      init,
      session.sessionId,
      turn.sessionTitle,
      started.name,
    );
    const attached = connection.opened();
    if (attached) attached.name = name;
    const standing = standingInstructions(context, gates, init);
    if (turn.session) {
      push([sessionOutput(newSession, opened, turn.session.freshReason, name, standing)]);
    }
    const wish = modeWish(definition, turn, policy !== null, gates.doing !== null);
    const applied = await applySessionSettings(
      connection.ctx,
      session,
      definition,
      turn.settings,
      wish,
      continued,
      connection.settings(),
    );
    connection.keepSettings(applied.live);
    turn.clock?.mark('settings');
    push(settingsOutputs(applied, workspace.repo?.following ?? null));
    push(agentInfoOutputs(init));
    const sessionNotes = turn.session ? [sessionNote(opened, turn.session)] : [];
    const notes = [applied.using, ...sessionNotes, ...workspace.notes, ...started.notes];
    for (const note of [...notes, ...applied.notes]) {
      if (note) push(mapper.note(note));
    }
    const { live } = applied;
    const ranModel = watchRanModel(definition.id, definition.name, live, mapper.note);
    const allowed = modeAllowed(definition, policy !== null, gates.doing !== null);
    mapper.trackSettings(
      { ...applied.current, mode: applied.mode, values: applied.values },
      {
        allowed,
        fastOption: fastOptionOf(definition.id) ?? undefined,
        name: (mode) => modeName(live.options(), mode),
      },
    );
    const modeStops = turn.modeRequests?.subscribe((mode) =>
      switchMode(live, mode, allowed, definition.name, push, mapper),
    );
    const taskStops = stopTasksOnRequest(connection.ctx, session.sessionId, turn.taskStops);
    const stopRequests = () => {
      modeStops?.();
      taskStops();
    };
    signal.addEventListener('abort', stopRequests, { once: true });
    if (signal.aborted) return 'cancelled';
    const cancel = () =>
      void connection.ctx
        .notify(acp.methods.agent.session.cancel, { sessionId: session.sessionId })
        .catch(() => undefined);
    signal.addEventListener('abort', cancel, { once: true });
    const promptOptions = {
      attachments: turn.attachments ?? [],
      support,
      projectRoots: policy?.roots.map((root) => root.path) ?? [],
      chatFolder: turn.chatFolder === true,
      changesAllowed: gates.doing !== null,
      commandsAllowed: gates.gated !== null,
      readOnlyFolders: sparkReadDirs(turn.spark),
      toolsAvailable:
        newSession.mcpServers.length > 0 ||
        sparkAcpServer(context.tools, definition, init) !== null ||
        (definition.repoStyle === 'codex' && workspace.spark !== null),
    };
    const compactions = completedCompactions(
      connection.updates
        .waiting()
        .flatMap((message) => (message.kind === 'session_update' ? [message.update] : [])),
    );
    const told = withChangedInstructions(
      turn,
      standing,
      continued,
      keepsFirstPrompt(definition),
      compactions.size > 0,
    );
    const blocks = turn.live?.continuation
      ? null
      : await firstBlocks(told, continued, promptOptions, folder, mapper, push, definition);
    const toldIds = blocks && carriesChangedInstructions(told) ? compactions : new Set<string>();
    await turn.modeRequests?.settled();
    if (signal.aborted) {
      stopRequests();
      signal.removeEventListener('abort', cancel);
      return 'cancelled';
    }
    turn.clock?.mark('prompt built');
    const stopReason = await runPrompts({
      session: {
        prompt: (sent) => {
          const answered = session.prompt(sent);
          push(prompted.sent());
          return answered;
        },
        nextUpdate: () => connection.updates.next(),
      },
      blocks,
      followUp: { ...promptOptions, attachments: [] },
      folder,
      turn,
      signal,
      mapper,
      tokens: createTurnTokens(definition.cli === 'claude'),
      requests,
      push,
      see: prompted.seeing(
        updateSink({
          agentName: definition.name,
          live,
          mapper,
          ranModel,
          commands: createCommandTracker(definition.streamsCommandOutput === true),
          subagentCommands: createSubagentCommandTracker(definition.streamsCommandOutput === true),
          rails: gates.rails,
          flagsRails: gates.doing !== null,
          webReads: createWebReadWatch(),
          backgroundPulls: connection.backgroundPulls,
          push: (outputs) => push(markToldCompactions(outputs, toldIds)),
        }),
      ),
      background: connection.background,
      steers: steeringSupported(init),
      readsWhileWorking: () => definition.id === 'claude' && !asks.any(),
      asksOpen: () => asks.any(),
      steer: (steering) =>
        attachSteering(
          connection.ctx,
          init,
          session.sessionId,
          steering,
          { support, folder },
          turn.modeRequests,
          needsFirstWords(definition, applied.current.model)
            ? () => firstWords(() => mapper.repliedWithText() || mapper.didWork(), signal)
            : undefined,
        ),
      ...(context.writeUpMs === undefined ? {} : { writeUpMs: context.writeUpMs }),
      ...(context.holdCeilingMs === undefined ? {} : { holdCeilingMs: context.holdCeilingMs }),
    });
    stopRequests();
    signal.removeEventListener('abort', cancel);
    return stopReason;
  } finally {
    unbind();
    await folder.remove();
  }
}

type PromptOptions = NonNullable<Parameters<typeof conversationBlocks>[2]>;

function firstTurnCommands(turn: ProviderTurn, definition: AgentDefinition): string[] {
  if (definition.cli !== 'claude') return [];
  const plugins = (turn.userPlugins ?? []).flatMap((plugin) =>
    pluginCommandNames(plugin.name, plugin.parsed),
  );
  const repo = (turn.repo ?? []).flatMap((root) =>
    [...(root.skills ?? []), ...root.commands].map((entry) => entry.name),
  );
  return [...plugins, ...repo];
}

async function firstBlocks(
  turn: ProviderTurn,
  continued: boolean,
  promptOptions: PromptOptions,
  folder: AttachmentFolder,
  mapper: TurnMapper,
  push: (outputs: ProviderOutput[]) => void,
  definition: AgentDefinition,
): Promise<acp.ContentBlock[]> {
  const sent = afterOpening(turn, continued);
  for (const step of contextSteps(sent.history, promptOptions)) push(mapper.note(step));
  const request = continued ? (sent.session?.followUp ?? turn.prompt) : turn.prompt;
  const slash = slashPrompt(
    request,
    definition.name,
    continued ? (turn.session?.resume?.commands ?? []) : null,
    firstTurnCommands(turn, definition),
  );
  if (slash.note) push(mapper.note(slash.note));
  const attachments = promptOptions.attachments ?? [];
  const support = promptOptions.support ?? TEXT_ONLY;
  if (!continued && slash.kind === 'command') {
    const paths = await folder.prepare(attachments, commandFirstSupport(support));
    return commandFirstBlocks(sent.history, commandPreamble(sent), slash.text, {
      ...promptOptions,
      paths,
    });
  }
  if (continued && slash.kind === 'command' && carriesChangedInstructions(sent)) {
    const paths = await folder.prepare(attachments, commandFirstSupport(support));
    return commandFirstBlocks([], sent.turnPreamble ?? '', slash.text, { ...promptOptions, paths });
  }
  const paths = await folder.prepare(attachments, support);
  const withPaths = { ...promptOptions, paths };
  const text = promptText(sent, request, slash, continued);
  return continued
    ? followUpBlocks(text, withPaths)
    : conversationBlocks(sent.history, text, withPaths);
}
