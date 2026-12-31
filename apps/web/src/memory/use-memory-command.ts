import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DEFAULT_ASSISTANT_IDENTITY,
  campSectionFor,
  memoryCommandTo,
  parseMemoryCommand,
  type MemoryAddressee,
  type MemoryCommandRejection,
  type MemoryCommandResult,
  type MemoryDestination,
  type MemoryNames,
  type MemoryTarget,
  type ParsedMemoryCommand,
} from '@spark-outpost/contracts';
import { aboutMeKey } from '../api/about-me.ts';
import { assistantKeys, createAssistantApi } from '../api/assistant.ts';
import { campBriefingKey, campListKey } from '../api/camp-memory.ts';
import { ApiError, queryKeys, useApi } from '../api/client.ts';
import { usePaneRemote } from '../phone/use-pane-remote.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { teammateKeys } from '../teammates/teammates-api.ts';
import { useTeammates } from '../teammates/use-teammates.ts';
import { createMemoryApi, sparkMemoryKey } from './memory-api.ts';
import {
  CAMP_GONE,
  FORGOTTEN_LINE,
  SECRET_LINE,
  SPARK_GONE,
  rejectionWords,
  destinationHint,
  lineProblemWords,
} from './memory-words.ts';

const RETRY_WAITS_MS = [300, 900];
const IDENTITY_FRESH_MS = 30_000;

export type MemoryPick = MemoryAddressee | 'about_me';

interface Attempt {
  operationId: string;
  target: MemoryTarget;
  text: string;
  submitted: string;
}

export type MemoryNotice =
  | { kind: 'receipt'; result: MemoryCommandResult }
  | { kind: 'refused'; words: string; submitted: string; openMemory: boolean }
  | { kind: 'rejected'; reason: MemoryCommandRejection; submitted: string }
  | { kind: 'renamed'; name: string; attempt: Attempt }
  | { kind: 'failed'; words: string; attempt: Attempt };

interface MemoryCommandOptions {
  conversationId: string | null;
  draft: string;
  camps?: readonly MemoryAddressee[];
  off?: boolean;
  onSaved: (submitted: string) => void;
}

export interface MemoryCommands {
  ready: boolean;
  busy: boolean;
  hint: string | null;
  notice: MemoryNotice | null;
  sparks: readonly MemoryAddressee[];
  take: (text: string, extras: boolean) => boolean;
  saveTo: (pick: MemoryPick) => void;
  again: () => void;
}

type Saved = Exclude<ParsedMemoryCommand, { kind: 'rejected' }>;

function targetOf(parsed: Saved): MemoryTarget {
  if (parsed.kind === 'about_me') return { kind: 'about_me' };
  if (parsed.kind === 'camp') {
    const { id, name } = parsed.camp;
    return { kind: 'camp', campId: id, expectedName: name, section: campSectionFor(parsed.text) };
  }
  return { kind: 'spark', sparkId: parsed.spark.id, expectedName: parsed.spark.name };
}

function renamedTarget(now: MemoryDestination, asked: MemoryTarget): MemoryTarget | null {
  if (now.kind === 'about_me' || !now.name) return null;
  if (now.kind === 'spark') {
    return now.sparkId ? { kind: 'spark', sparkId: now.sparkId, expectedName: now.name } : null;
  }
  return asked.kind === 'camp' && now.campId ? { ...asked, expectedName: now.name } : null;
}

function listsOf(target: MemoryDestination): (readonly string[])[] {
  if (target.kind === 'about_me') return [aboutMeKey];
  if (target.kind === 'camp') {
    return [campListKey, ...(target.campId ? [campBriefingKey(target.campId)] : [])];
  }
  return [teammateKeys.all, ...(target.sparkId ? [sparkMemoryKey(target.sparkId)] : [])];
}

const retriable = (error: unknown) =>
  error instanceof ApiError && (error.status === 0 || error.status >= 500);

type MemoryApi = ReturnType<typeof createMemoryApi>;

async function sendWithRetry(
  memoryApi: MemoryApi,
  attempt: Attempt,
  conversationId: string | null,
) {
  for (let tries = 0; ; tries += 1) {
    try {
      return await memoryApi.command({
        operationId: attempt.operationId,
        target: attempt.target,
        text: attempt.text,
        origin: { conversationId },
      });
    } catch (error) {
      const wait = RETRY_WAITS_MS[tries];
      if (wait === undefined || !retriable(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

function submittedOf(notice: MemoryNotice): string | null {
  if (notice.kind === 'receipt') return null;
  return 'attempt' in notice ? notice.attempt.submitted : notice.submitted;
}

const NO_CAMPS: readonly MemoryAddressee[] = [];

function useNames(
  active: boolean,
  camps: readonly MemoryAddressee[],
): { names: MemoryNames; ready: boolean } {
  const { teammates, state } = useTeammates();
  const assistantApi = usePlaceApi(createAssistantApi);
  const assistant = useQuery({
    queryKey: assistantKeys.settings,
    queryFn: assistantApi.settings,
    staleTime: IDENTITY_FRESH_MS,
    enabled: active,
  });
  const assistantName = (assistant.data?.identity ?? DEFAULT_ASSISTANT_IDENTITY).name;
  const camp = camps.length === 1 ? camps[0]! : null;
  const names = useMemo(
    () => ({ sparks: teammates, assistantName, camp }),
    [teammates, assistantName, camp],
  );
  return { names, ready: active && state === 'ready' && assistant.isSuccess };
}

function useNotedInChat(conversationId: string | null): readonly string[] | undefined {
  const api = useApi();
  const noted = useQuery({
    queryKey: queryKeys.conversation(conversationId ?? ''),
    queryFn: () => api.getConversation(conversationId ?? ''),
    enabled: false,
    select: (detail) => detail.memoryNotes?.map((note) => note.operationId),
  });
  return conversationId ? noted.data : undefined;
}

export function useMemoryCommand(options: MemoryCommandOptions): MemoryCommands {
  const { conversationId, draft, camps = NO_CAMPS, off = false, onSaved } = options;
  const { remote, session } = usePaneRemote();
  const queryClient = useQueryClient();
  const memoryApi = usePlaceApi(createMemoryApi);
  const { names, ready } = useNames(!off && session !== undefined && !remote, camps);
  const noted = useNotedInChat(conversationId);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<MemoryNotice | null>(null);
  const parsed = useMemo(
    () => (ready && !draft.trimStart().startsWith('/') ? parseMemoryCommand(draft, names) : null),
    [ready, draft, names],
  );

  const refresh = async (result: MemoryCommandResult) => {
    for (const queryKey of listsOf(result.target)) void queryClient.invalidateQueries({ queryKey });
    if (conversationId) {
      await queryClient.invalidateQueries({ queryKey: queryKeys.conversation(conversationId) });
    }
  };

  const settle = (result: MemoryCommandResult, attempt: Attempt): MemoryNotice => {
    const { submitted } = attempt;
    const refused = (words: string, openMemory = false): MemoryNotice => ({
      kind: 'refused',
      words,
      submitted,
      openMemory,
    });
    if (result.outcome === 'added' || result.outcome === 'duplicate') onSaved(submitted);
    if (result.outcome === 'secret') return refused(SECRET_LINE);
    if (result.outcome === 'invalid') return refused(lineProblemWords(result.reason));
    if (result.outcome === 'forgotten') return refused(FORGOTTEN_LINE, true);
    if (result.outcome !== 'target_mismatch') return { kind: 'receipt', result };
    if (result.reason === 'no_camp') return refused(rejectionWords('no_camp'));
    const target = renamedTarget(result.target, attempt.target);
    if (!target || target.kind === 'about_me') {
      return refused(attempt.target.kind === 'camp' ? CAMP_GONE : SPARK_GONE);
    }
    return {
      kind: 'renamed',
      name: target.expectedName,
      attempt: { ...attempt, operationId: crypto.randomUUID(), target },
    };
  };

  const run = async (attempt: Attempt) => {
    setBusy(true);
    try {
      const result = await sendWithRetry(memoryApi, attempt, conversationId);
      await refresh(result).catch(() => undefined);
      setNotice(settle(result, attempt));
    } catch (error) {
      const fresh = retriable(error) ? attempt : { ...attempt, operationId: crypto.randomUUID() };
      const words = error instanceof Error ? error.message : 'Something went wrong.';
      setNotice({ kind: 'failed', words: `Not saved. ${words}`, attempt: fresh });
    } finally {
      setBusy(false);
    }
  };

  const start = (command: Saved, submitted: string) => {
    const earlier = notice?.kind === 'failed' ? notice.attempt : null;
    const target = targetOf(command);
    const same =
      earlier?.submitted === submitted &&
      earlier.text === command.text &&
      JSON.stringify(earlier.target) === JSON.stringify(target);
    void run(
      same ? earlier : { operationId: crypto.randomUUID(), target, text: command.text, submitted },
    );
  };

  const take = (text: string, extras: boolean) => {
    if (!ready || extras || text.trimStart().startsWith('/')) return false;
    if (busy) return true;
    const command = parseMemoryCommand(text, names);
    if (!command) {
      setNotice(null);
      return false;
    }
    if (command.kind === 'rejected') {
      setNotice({ kind: 'rejected', reason: command.reason, submitted: text });
      return true;
    }
    start(command, text);
    return true;
  };

  const saveTo = (pick: MemoryPick) => {
    if (notice?.kind !== 'rejected' || busy) return;
    const command = memoryCommandTo(notice.submitted, pick);
    if (!command) return;
    if (command.kind === 'rejected') {
      setNotice({ kind: 'rejected', reason: command.reason, submitted: notice.submitted });
      return;
    }
    start(command, notice.submitted);
  };

  const again = () => {
    if (busy || (notice?.kind !== 'failed' && notice?.kind !== 'renamed')) return;
    void run(notice.attempt);
  };

  const shown = (() => {
    if (!notice) return null;
    if (notice.kind === 'receipt') {
      return noted?.includes(notice.result.operationId) ? null : notice;
    }
    return submittedOf(notice) === draft ? notice : null;
  })();

  return {
    ready,
    busy,
    hint: destinationHint(parsed),
    notice: shown,
    sparks: names.sparks,
    take,
    saveTo,
    again,
  };
}
