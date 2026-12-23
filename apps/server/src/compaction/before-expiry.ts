import { COLD_CACHE_MIN_TOKENS } from '@spark-outpost/contracts';
import { insertFinishedRunEntries } from '../persistence/audit-log.ts';
import { insertCompaction } from '../persistence/compactions.ts';
import type { Db } from '../persistence/db.ts';
import { chatsNearExpiry, type NearExpiry } from '../persistence/idle-chats.ts';
import { openChatSessions, recordCompacted } from '../persistence/provider-sessions.ts';
import { sessionCommands } from '../persistence/session-commands.ts';
import type { TurnDeps } from '../workflow/agent-turn.ts';
import { withChatFolder } from '../workflow/chat-folder.ts';
import { loadRunInput } from '../workflow/run-input.ts';
import { compactInSession, compactTakesInput, offersCompact } from './agent-compact.ts';
import { chatLiveState } from './before-turn.ts';
import { modeOf } from './candidate.ts';
import { handoffInstructions } from './handoff-instructions.ts';
import { agentCompactWorked, readingOf } from './policy.ts';

export const EXPIRY_WINDOW = { fromMinutes: 50, toMinutes: 57 };
const AT_ONCE = 2;

type ExpiryDeps = TurnDeps & { chatFolders?: string | undefined };

export interface BeforeExpiry {
  sweep(now?: Date): Promise<void>;
  interrupt(conversationId: string): Promise<void>;
  settle(): Promise<void>;
  stop(): Promise<void>;
}

async function summarize(deps: ExpiryDeps, chat: NearExpiry, signal: AbortSignal): Promise<void> {
  const { db } = deps;
  const session = (await openChatSessions(db, chat.conversationId)).find(
    (open) => open.provider === chat.provider,
  );
  const reading = session ? readingOf(session.contextUsed, session.contextSize) : null;
  if (!session || !reading || reading.used < COLD_CACHE_MIN_TOKENS) return;
  const commands = await sessionCommands(db, session.id);
  const names = commands.map((command) => command.name);
  if (!offersCompact(names)) return;
  const input = await withChatFolder(deps.chatFolders, await loadRunInput(db, chat.runId));
  const liveState = await chatLiveState(deps, input);
  if (signal.aborted) return;
  const compacted = await compactInSession(
    deps,
    {
      runId: chat.runId,
      write: (entries) => insertFinishedRunEntries(db, chat.runId, entries),
    },
    input,
    {
      session,
      mode: modeOf(session.agentKey),
      commands: names,
      compactTakesInput: compactTakesInput(commands),
      model: input.settings.model,
      effort: input.settings.effort,
    },
    async () => null,
    signal,
    handoffInstructions(liveState, new Date()),
  );
  if (!compacted || !agentCompactWorked(reading, compacted.after)) {
    if (signal.aborted) return;
    console.error(`Summarizing chat ${chat.conversationId} before its cache expired did not work`);
    return;
  }
  if (!(await recordCompacted(db, session.id, compacted.after))) return;
  await insertCompaction(db, {
    conversationId: chat.conversationId,
    runId: chat.runId,
    sessionRowId: session.id,
    agentKey: session.agentKey,
    method: 'agent',
    tokensBefore: reading.used,
    tokensAfter: null,
    contextSize: compacted.after.size,
    summary: compacted.text || null,
    lastMessageId: session.lastMessageId,
  });
  await db.query(`SELECT pg_notify('changes', $1)`, [
    JSON.stringify({ kind: 'conversation', conversationId: chat.conversationId, runId: null }),
  ]);
}

interface Summary {
  abort: AbortController;
  done: Promise<void>;
}

export function summariesBeforeExpiry(deps: ExpiryDeps & { db: Db }): BeforeExpiry {
  const running = new Map<string, Summary>();
  const tried = new Map<string, string>();
  let stopped = false;
  const start = (chat: NearExpiry) => {
    if (stopped || running.size >= AT_ONCE || running.has(chat.conversationId)) return;
    if (tried.get(chat.conversationId) === chat.runId) return;
    tried.set(chat.conversationId, chat.runId);
    const abort = new AbortController();
    const done = summarize(deps, chat, abort.signal)
      .catch((error: unknown) =>
        console.error(`Could not summarize chat ${chat.conversationId} before expiry`, error),
      )
      .finally(() => running.delete(chat.conversationId));
    running.set(chat.conversationId, { abort, done });
  };
  const settle = async () => {
    await Promise.all([...running.values()].map((summary) => summary.done));
  };
  return {
    async sweep(now = new Date()) {
      for (const chat of await chatsNearExpiry(deps.db, now, EXPIRY_WINDOW)) start(chat);
    },
    async interrupt(conversationId) {
      const summary = running.get(conversationId);
      summary?.abort.abort();
      await summary?.done;
    },
    settle,
    async stop() {
      stopped = true;
      for (const summary of running.values()) summary.abort.abort();
      await settle();
    },
  };
}
