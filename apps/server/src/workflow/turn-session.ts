import type { AgentCommand, SessionEvent } from '@spark-outpost/contracts';
import type {
  ContextReading,
  ProviderSessionRecord,
  SweepLimits,
} from '../persistence/provider-sessions.ts';
import type { NewCompaction } from '../persistence/compactions.ts';
import { readingOf, selfCompacted } from '../compaction/policy.ts';
import type { ProviderOutput, SessionTarget } from '../providers/provider.ts';
import type { RunSessions } from '../run-store/run-sessions.ts';
import type { StopReason } from './agent-turn.ts';
import { sameModel, type KnownWindow } from '../usage/context-window.ts';
import type { RunInput } from './run-input.ts';
import { modelChange, sessionEvent, type SessionFacts } from './session-events.ts';
import { agentDefinitions } from '../agents/acp/agents.ts';
import {
  RESUME_REASONS,
  STOPPED_REPLY,
  SESSION_IDLE_MS,
  replyHash,
  sessionWorkdir,
} from './session-decision.ts';

export type SessionOutput = Extract<ProviderOutput, { kind: 'session' }>;
type UsageOutput = Extract<ProviderOutput, { kind: 'usage' }>;
type SettingsOutput = Extract<ProviderOutput, { kind: 'session_settings' }>;

export interface TurnSession {
  target: SessionTarget;
  knownWindow: KnownWindow | null;
  started(output: SessionOutput): Promise<void>;
  commands(commands: readonly AgentCommand[]): Promise<void>;
  settings(output: SettingsOutput): Promise<void>;
  compacted(told?: boolean): Promise<void>;
  noteSession(output: SessionOutput): void;
  usage(output: UsageOutput): Promise<UsageOutput>;
  finished(result: TurnEnd): Promise<void>;
}

export interface TurnEnd {
  outcome: string;
  messageId: string | null;
  text: string;
  stopReason?: StopReason | null;
}

export const DEFAULT_SWEEP_LIMITS: SweepLimits = {
  idleMs: SESSION_IDLE_MS,
};

function acrossFolders(provider: string): boolean {
  const definitions: Record<string, { resumesAcrossFolders?: boolean } | undefined> =
    agentDefinitions;
  return definitions[provider]?.resumesAcrossFolders === true;
}

export async function prepareTurnSession(
  sessions: RunSessions,
  input: RunInput,
  limits: SweepLimits = DEFAULT_SWEEP_LIMITS,
  now = new Date(),
): Promise<TurnSession | null> {
  const plan = await sessions.planSession(input, limits.idleMs, now);
  if (!plan) return null;
  const { chatTurn, conversation, key, hash, stored, decision, handoffReason, handoff } = plan;
  const { missed, commands, followUp } = plan;
  const conversationId = input.identity.threadId;
  const interrupted = input.continuesRunId != null && stored?.lastReplyHash === null;
  const workdir = input.projectRoots.length === 0 ? sessionWorkdir(conversationId, key) : null;
  const resume = decision.resume && {
    ...decision.resume,
    ...(commands.length > 0 ? { commands: commands.map((command) => command.name) } : {}),
    ...(conversation && acrossFolders(input.provider) ? { anyFolder: true } : {}),
    ...(stored?.agentTitle ? { title: stored.agentTitle } : {}),
    ...(stored?.promptHash ? { promptHash: stored.promptHash } : {}),
  };
  const facts: SessionFacts = {
    provider: input.provider,
    agentKey: key,
    model: input.settings.model,
    previous: stored,
    seedChars: handoff ? handoff.length + input.prompt.length : seedChars(input),
    handoff: handoff !== null,
    now,
  };
  const record = (event: SessionEvent | null) =>
    event
      ? sessions
          .recordSessionEvent({
            conversationId,
            sessionRowId: rowId,
            runId: input.identity.runId,
            event,
          })
          .catch((error: unknown) => console.error('Could not record a session event', error))
      : Promise.resolve();
  let sessionId: string | null = null;
  let rowId: string | null = null;
  let costBaseline = 0;
  let continued = false;
  let promptHash: string | null = null;
  let context: ContextReading | null = null;
  const previous = stored ? readingOf(stored.contextUsed, stored.contextSize) : null;
  const noteSession = (output: SessionOutput) => {
    continued = output.continued;
    costBaseline = output.continued ? (stored?.reportedCostUsd ?? 0) : 0;
  };
  const selfCompaction = (reading: ContextReading, ownerRunId: string): NewCompaction | null => {
    if (!continued || rowId !== stored?.id || !selfCompacted(previous, reading)) return null;
    return {
      conversationId,
      runId: ownerRunId,
      sessionRowId: rowId,
      agentKey: key,
      method: 'agent-auto',
      tokensBefore: previous?.used ?? null,
      tokensAfter: reading.used,
      contextSize: reading.size,
      summary: null,
      lastMessageId: null,
    };
  };
  let toldAfterCompaction = false;
  const forgetPrompt = async (told = false) => {
    if (told) toldAfterCompaction = true;
    else promptHash = null;
    if (rowId) await sessions.forgetPrompt(rowId);
  };
  const noteContext = async () => {
    if (!context) return;
    const ownerRunId = input.parentRunId ?? input.identity.runId;
    const compaction = selfCompaction(context, ownerRunId);
    if (compaction && !toldAfterCompaction) await forgetPrompt();
    await sessions.settleContext(ownerRunId, rowId, context.used, compaction);
  };
  return {
    target: {
      workdir,
      resume,
      freshReason: decision.freshReason ?? (decision.resume ? null : handoffReason),
      ...(followUp ? { followUp } : {}),
      ...(interrupted ? { interrupted } : {}),
      ...(handoff ? { handoff } : {}),
      ...(missed.length > 0 ? { missed } : {}),
    },
    knownWindow:
      previous && !switchedModel(stored, input)
        ? { model: stored?.model ?? null, size: previous.size }
        : null,
    noteSession,
    async started(output) {
      noteSession(output);
      sessionId = output.sessionId;
      promptHash = output.promptHash ?? null;
      const opened = await sessions.startSession({
        conversationId,
        provider: input.provider,
        agentKey: key,
        sessionId: output.sessionId,
        cwd: output.cwd,
        workdir,
        additionalDirs: output.additionalDirectories,
        settingsHash: hash,
        replacedReason: output.freshReason ?? RESUME_REASONS.replaced,
        agentTitle: output.title ?? null,
        promptHash: output.continued ? null : promptHash,
        forgetsPrompt: output.continued && promptHash !== null && promptHash !== stored?.promptHash,
      });
      if (opened === 'taken') return;
      rowId = opened.rowId;
      if (!rowId) return;
      if (output.continued && costBaseline > 0) {
        await sessions.recordReportedCost(rowId, costBaseline);
      }
      await record(sessionEvent(facts, output));
    },
    async settings(output) {
      if (!rowId || !sessionId) return;
      await sessions.recordAppliedSettings(rowId, output);
      if (continued) await record(modelChange(facts, sessionId, output));
    },
    async commands(commands) {
      if (rowId) await sessions.recordSessionCommands(rowId, commands);
    },
    compacted: forgetPrompt,
    async usage(output) {
      context = readingOf(output.contextUsed, output.contextSize) ?? context;
      if (output.costUsd === null) return output;
      if (rowId) await sessions.recordReportedCost(rowId, output.costUsd);
      if (output.costUsd < costBaseline) costBaseline = 0;
      return { ...output, costUsd: output.costUsd - costBaseline };
    },
    async finished(result) {
      if (!rowId) return;
      if (resumableStop(input, result)) {
        if (context && selfCompaction(context, input.identity.runId)) await forgetPrompt();
        await sessions.finishSession(rowId, {
          lastMessageId: chatTurn ? result.messageId : null,
          replyHash: STOPPED_REPLY,
          context,
        });
        return;
      }
      if (result.outcome !== 'succeeded' || (chatTurn && !result.messageId && !input.agentCycle)) {
        await sessions.closeSession(rowId, RESUME_REASONS.unfinished);
        return;
      }
      await noteContext();
      await sessions.finishSession(rowId, {
        lastMessageId: chatTurn ? result.messageId : null,
        replyHash: replyHash(result.text),
        context,
        ...(continued && promptHash ? { promptHash } : {}),
      });
    },
  };
}

function switchedModel(stored: ProviderSessionRecord | null, input: RunInput): boolean {
  const chosen = input.settings.model;
  if (chosen === null || !stored?.model) return false;
  return !sameModel(input.provider, stored.model, chosen);
}

export interface TurnSessionDeps {
  runStore: RunSessions;
  sessionLimits?: SweepLimits;
}

export function turnSessionFor(deps: TurnSessionDeps, input: RunInput) {
  if (input.pilot) return Promise.resolve(null);
  return prepareTurnSession(deps.runStore, input, deps.sessionLimits);
}

function seedChars(input: RunInput): number {
  const history = input.seed ? input.history.slice(input.seed.historyFrom) : input.history;
  const sent = history.reduce((chars, turn) => chars + turn.content.length, 0);
  return sent + (input.seed?.text.length ?? 0) + input.prompt.length;
}

function resumableStop(input: RunInput, result: TurnEnd): boolean {
  const stopped = result.stopReason === 'cancelled' || result.stopReason === 'quit';
  if (result.outcome !== 'cancelled' || !stopped) return false;
  return input.parentRunId !== null || result.messageId !== null;
}
