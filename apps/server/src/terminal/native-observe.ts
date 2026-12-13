import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  isTrackedTerminalProvider,
  permissionFor,
  type TrackedTerminalProvider,
} from '@spark-outpost/contracts';
import { sendUserMessage } from '../persistence/conversations.ts';
import type { Db } from '../persistence/db.ts';
import { nativeTerminalTarget } from '../persistence/native-terminal-settings.ts';
import { recordSessionEnd } from '../persistence/native-terminal-mod-reports.ts';
import { recordNativeStep } from '../persistence/native-terminal-steps.ts';
import {
  acceptNativeEvent,
  setNativeRun,
  setNativeTerminalState,
} from '../persistence/native-terminal-turns.ts';
import type { ApprovalWaiters } from '../workflow/approval-waiters.ts';
import { loadRunInput } from '../workflow/run-input.ts';
import {
  boundedNativeMode,
  nativeActivity,
  nativeTurnContext,
  observedNativeMode,
} from './native-context.ts';
import { NativeRuntimeError, type nativeControl } from './native-control.ts';
import { parseNativeHook, type NativeHookEvent } from './native-hooks.ts';
import { readModTelemetry, recordModTelemetry } from './mod-telemetry.ts';
import { chatRecordFor } from './chat-record.ts';
import type { NativeUsage } from './native-usage.ts';
import type { LiveSession } from './native-runtime-types.ts';

export const hookTokenDigest = (token: string) => createHash('sha256').update(token).digest('hex');
const digest = hookTokenDigest;
const HANDBACK = 'SubagentHandback';
const envelopeSchema = z.strictObject({
  sessionId: z.uuid(),
  provider: z.enum(['claude', 'codex']),
  eventId: z.uuid(),
  payload: z.unknown(),
});

function interruptEventId(session: LiveSession, nativeTurnId: string): string {
  const hash = createHash('sha256')
    .update(JSON.stringify([session.row.id, session.row.generation, nativeTurnId, 'interrupt']))
    .digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    hash.slice(12, 16),
    hash.slice(16, 20),
    hash.slice(20, 32),
  ].join('-');
}

function ownTurn(session: LiveSession, event: NativeHookEvent): boolean {
  const open = session.row.native_turn_id;
  if (!session.context) return false;
  if (event.nativeTurnId && session.completedTurns.has(event.nativeTurnId)) return false;
  return !(event.nativeTurnId && open && event.nativeTurnId !== open);
}

export function nativeObserver({
  db,
  waiters,
  tokens,
  enqueue,
  control: { syncScope, closeTurn, completed, retractTurn },
  usage,
}: {
  db: Db;
  waiters: ApprovalWaiters;
  tokens: Map<string, LiveSession>;
  enqueue: <T>(session: LiveSession, work: () => Promise<T>) => Promise<T>;
  control: ReturnType<typeof nativeControl>;
  usage: NativeUsage;
}) {
  const turn = async (
    session: LiveSession,
    provider: TrackedTerminalProvider,
    event: NativeHookEvent,
    eventId: string,
  ) => {
    if ((session.seedPending || session.currentPromptEventId === eventId) && session.context)
      session.seedPending = false;
    else {
      if (session.context)
        await closeTurn(
          session,
          'outcome_unknown',
          'A new prompt arrived before completion was observed.',
        );
      session.currentPromptEventId = eventId;
      const target = await nativeTerminalTarget(db, session.row.conversation_id, provider);
      const mode = session.mode ?? (provider === 'claude' ? 'plan' : 'read-only');
      const sent = await sendUserMessage(
        db,
        session.row.conversation_id,
        {
          id: eventId,
          content: event.prompt || 'Continue in the native terminal.',
        },
        { ...target, agentMode: mode, permission: permissionFor(provider, mode) },
      );
      if (
        !(await setNativeRun(db, {
          ...session.row,
          runId: sent.run.id,
          ...(event.nativeTurnId ? { nativeTurnId: event.nativeTurnId } : {}),
        }))
      )
        throw new NativeRuntimeError('This terminal turn is no longer current.', 409);
      session.context = await nativeTurnContext(
        db,
        session.row,
        await loadRunInput(db, sent.run.id),
        session.mode,
        waiters,
      );
    }
    session.currentPromptEventId = eventId;
    session.row.native_turn_id = event.nativeTurnId ?? null;
    await session.context!.mode(session.mode);
    syncScope(session);
  };
  const observe = async (session: LiveSession, event: NativeHookEvent, eventId: string) => {
    const provider = session.row.provider;
    if (!isTrackedTerminalProvider(provider)) return;
    const retryCompletion = session.completedEvents.has(eventId);
    if (retryCompletion && session.completedEvents.get(eventId) !== session.currentPromptEventId)
      return;
    const handedBack = event.nativeTurnId ? usage.ownerRun(session, event.nativeTurnId) : null;
    if (!retryCompletion && handedBack) {
      if (event.tool) await recordNativeStep(db, handedBack, event.tool);
      if (['stop', 'interrupt', 'error'].includes(event.kind) && session.row.state !== 'ready') {
        await setNativeTerminalState(db, { ...session.row, state: 'ready' });
        session.row.state = 'ready';
      }
      return;
    }
    if (!retryCompletion && event.tool?.agentId && !ownTurn(session, event)) {
      const runId = usage.agentRun(session, event.tool.agentId);
      if (runId) await recordNativeStep(db, runId, event.tool);
      return;
    }
    if (!retryCompletion && event.nativeTurnId && session.completedTurns.has(event.nativeTurnId))
      return;
    if (
      !retryCompletion &&
      event.kind !== 'prompt' &&
      event.kind !== 'session_start' &&
      event.kind !== 'session_end'
    ) {
      if (
        !session.context ||
        (event.nativeTurnId &&
          session.row.native_turn_id &&
          event.nativeTurnId !== session.row.native_turn_id)
      )
        return;
    }
    if (
      event.kind === 'prompt' &&
      event.nativeTurnId &&
      event.nativeTurnId === session.row.native_turn_id &&
      !session.seedPending &&
      session.currentPromptEventId !== eventId
    )
      return;
    if (event.permissionMode !== undefined) {
      const mode = boundedNativeMode(
        provider,
        session.ceiling,
        observedNativeMode(provider, event),
      );
      if (mode !== session.mode) {
        session.mode = mode;
        await session.context?.mode(mode);
      }
    }
    if (event.kind === 'prompt') await turn(session, provider, event, eventId);
    if (event.tool?.agentId) usage.agentRun(session, event.tool.agentId);
    if (event.tool && session.context && !retryCompletion)
      await recordNativeStep(db, session.context.input.identity.runId, event.tool);
    if (['stop', 'interrupt', 'error'].includes(event.kind)) completed(session, eventId);
    if (event.kind === 'stop') await closeTurn(session, 'succeeded');
    if (event.kind === 'interrupt')
      await closeTurn(session, 'cancelled', 'Interrupted in the native terminal.');
    if (event.kind === 'error')
      await closeTurn(session, 'failed', 'The native agent reported a turn failure.');
    if (event.kind === 'session_end') {
      if (session.context)
        await closeTurn(
          session,
          'outcome_unknown',
          event.reason
            ? `The native session ended (${event.reason}).`
            : 'The native session ended.',
        );
      session.nativeSessionEnded = true;
      if (event.reason)
        await recordSessionEnd(db, session.row.id, {
          reason: event.reason,
          resumeId: event.nativeSessionId ?? session.row.native_session_id,
          at: new Date(),
        });
    }
    if (event.kind === 'session_start') session.nativeSessionEnded = false;
    const state = nativeActivity(event, session.context !== null, session.row.state);
    if (state.startsWith('waiting_')) session.hookWaits = (session.hookWaits ?? 0) + 1;
    const nativeSessionId = event.nativeSessionId ?? session.row.native_session_id;
    const nativeTurnId = event.nativeTurnId ?? session.observedTurnId;
    if (
      state === session.row.state &&
      nativeSessionId === session.row.native_session_id &&
      nativeTurnId === session.observedTurnId
    )
      return;
    await setNativeTerminalState(db, {
      ...session.row,
      state,
      ...(event.nativeSessionId ? { nativeSessionId: event.nativeSessionId } : {}),
      ...(event.nativeTurnId ? { nativeTurnId: event.nativeTurnId } : {}),
    });
    session.row.state = state;
    session.row.native_session_id = nativeSessionId;
    session.observedTurnId = nativeTurnId;
  };
  const accept = async (session: LiveSession, event: NativeHookEvent, eventId: string) => {
    const seen = await db.query(
      'SELECT 1 FROM native_terminal_events WHERE session_id = $1 AND generation = $2 AND event_id = $3',
      [session.row.id, session.row.generation, eventId],
    );
    if (seen.rowCount) return;
    await observe(session, event, eventId);
    await acceptNativeEvent(db, { ...session.row, eventId });
  };
  const interrupted = (session: LiveSession, nativeTurnId: string) =>
    enqueue(session, async () => {
      if (tokens.get(session.hookKey) !== session) return;
      if (!session.context || session.row.native_turn_id !== nativeTurnId) return;
      await accept(
        session,
        { kind: 'interrupt', nativeTurnId },
        interruptEventId(session, nativeTurnId),
      );
    });
  const interruptedTwice = (session: LiveSession, nativeTurnId: string) =>
    interrupted(session, nativeTurnId)
      .catch(() => interrupted(session, nativeTurnId))
      .catch(() => undefined);
  usage.onNotTyped((session, promptId) =>
    enqueue(session, () => retractTurn(session, promptId)).catch(() => undefined),
  );
  const hook = async (token: string, body: unknown) => {
    const session = tokens.get(digest(token));
    const parsed = envelopeSchema.safeParse(body);
    if (
      !session ||
      !parsed.success ||
      parsed.data.sessionId !== session.row.id ||
      parsed.data.provider !== session.row.provider
    )
      return false;
    const event = parseNativeHook(session.row.provider, parsed.data.payload);
    if (!event) return false;
    return enqueue(session, async () => {
      if (tokens.get(session.hookKey) !== session) return false;
      const anotherSession =
        event.nativeSessionId !== undefined &&
        session.row.native_session_id !== null &&
        event.nativeSessionId !== session.row.native_session_id;
      if (anotherSession && !(event.kind === 'session_start' && session.nativeSessionEnded))
        return false;
      await accept(session, event, parsed.data.eventId);
      if (event.transcriptPath && session.context)
        usage.follow(session, event.transcriptPath, event.model ?? null, interruptedTwice);
      if (event.agentTranscriptPath)
        usage.followAgent(session, event.agentTranscriptPath, event.tool?.agentId ?? null);
      if (event.agentTranscriptPath && event.tool?.phase === 'end' && event.tool.name === HANDBACK)
        await usage.endAgent(session, event.agentTranscriptPath);
      return true;
    });
  };
  const telemetry = async (token: string, body: unknown) => {
    const session = tokens.get(digest(token));
    const items = readModTelemetry(body);
    if (!session || session.row.provider !== 'claude' || !items) return false;
    const aborted = await enqueue(session, async () => {
      if (tokens.get(session.hookKey) !== session) return null;
      return recordModTelemetry(
        db,
        (prompt) => usage.promptRun(session, prompt),
        items,
        (runId) => chatRecordFor(db, session, runId),
        session.row.id,
      );
    });
    for (const prompt of aborted ?? []) void interruptedTwice(session, prompt);
    return aborted !== null;
  };
  return {
    hook,
    telemetry,
    resumeUsage: (session: LiveSession) => usage.resume(session, interruptedTwice),
  };
}
