import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  isTerminalRunStatus,
  quickCommand,
  directAppCommand,
  directExport,
  terminalRequest,
  pilotCloseTab,
  parsePilotSearch,
  pilotPosition,
  pilotCorrection,
  pilotCandidate,
  refersToApp,
  type PilotRequest,
} from '@spark-outpost/contracts';
import { assistantKeys, createAssistantApi } from '../api/assistant.ts';
import { invalidateChatDetail } from '../api/chat-detail.ts';
import { useApi } from '../api/client.ts';
import { useAssistantChat } from '../ask/use-ask.ts';
import { islandKeys } from '../island/island-api.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import { voiceApproval } from './pilot-approval.ts';
import { usePilotSession } from './use-pilot-session.ts';
import { desktopSpeech } from './speech-bridge.ts';

export { pilotCorrection, pilotInstruction } from '@spark-outpost/contracts';

export function wakeTranscript(text: string) {
  const request = pilotCorrection(text);
  return request &&
    (quickCommand(request) ||
      pilotCloseTab(request) ||
      parsePilotSearch(request) ||
      pilotPosition(request))
    ? `Pilot mode, ${request}`
    : text;
}

const thisComputer = apiFor(LOCAL_CONNECTION, createAssistantApi);

export type PilotModel = ReturnType<typeof usePilot>;

export function usePilot(
  request:
    | (Pick<PilotRequest, 'id' | 'content'> & {
        direct?: boolean;
        suggestedApp?: 'browser' | 'slack';
      })
    | null,
  compact: () => void,
  jevEnabled: boolean,
  wakeEnabled: boolean,
  voiceName: string | null = null,
) {
  const client = useQueryClient();
  const api = useApi();
  const { id, detail } = useAssistantChat();
  const session = usePilotSession(detail, wakeEnabled);
  const submitted = useRef<string | null>(null);
  const search = useMutation({
    mutationFn: async (task: Pick<PilotRequest, 'id' | 'content'>) => {
      const result = await desktopSpeech()?.pilotSearch?.(task.content);
      if (!result) throw new Error('Search unavailable');
      return result;
    },
    retry: false,
    networkMode: 'always',
  });
  const pending = useRef<string | null>(null);
  const [deferredStop, setDeferredStop] = useState(false);
  const stopRequest = useRef<string | null>(null);
  const cancel = useMutation({
    mutationFn: (runId: string) => api.cancelRun(runId, AbortSignal.timeout(10000)),
    onSettled: () => {
      if (id) void invalidateChatDetail(client, id);
    },
  });
  const start = useMutation({
    mutationFn: thisComputer.pilot,
    retry: false,
    networkMode: 'always',
    onError: session.end,
    onSuccess: ({ runId, conversationId, readyUntil }, input) => {
      session.submitted(input, readyUntil);
      if (stopRequest.current === input.id) cancel.mutate(runId);
      client.setQueryData(islandKeys.assistant, conversationId);
      void invalidateChatDetail(client, conversationId);
    },
    onSettled: () => {
      pending.current = null;
      setDeferredStop(false);
      void client.invalidateQueries({ queryKey: assistantKeys.settings });
      void client.invalidateQueries({ queryKey: assistantKeys.history });
      if (id) void invalidateChatDetail(client, id);
    },
  });
  const live = detail?.runs.find((r) => r.pilot && !isTerminalRunStatus(r.status));
  const mine = request && request.id === start.variables?.id;
  const started = start.data?.runId;
  const previous = detail?.runs.find((r) => r.id === started);
  const tracking = started && !previous && cancel.variables === started;
  const run =
    live ?? detail?.runs.find((r) => r.pilot && request && r.userMessageId === request.id);
  const runId = run?.id ?? (mine || tracking ? started : undefined);
  const conversationId = run ? id : start.data?.conversationId;
  const active = start.isPending || !!live || (!!runId && !run);
  const draft = !!request && !active && !run;
  const quick = request
    ? request.direct
      ? (directAppCommand(request.content) ?? directExport(request.content))
      : quickCommand(request.content)
    : null;
  const immediate = quick ?? (request ? pilotCloseTab(request.content) : null);
  const submit = search.mutate;
  useEffect(() => {
    if (!immediate || !request || submitted.current === request.id) return;
    submitted.current = request.id;
    submit(request);
  }, [immediate, request, submit]);
  const position = draft ? pilotPosition(request.content) : null;
  const preview = useQuery({
    queryKey: ['youtube-choice', request?.id],
    enabled: !!position,
    queryFn: async () => (await desktopSpeech()?.pilotPreview?.(request!.content)) ?? null,
    networkMode: 'always',
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  const target = draft ? parsePilotSearch(request.content) : null;
  const searched = request && search.variables?.id === request.id;
  const replacing = active && !!request && !mine && run?.userMessageId !== request.id;
  const approvalId =
    live && detail?.approvals.find((a) => a.runId === live.id && a.status === 'pending')?.id;
  const waiting = !replacing && (live?.status === 'awaiting_approval' || !!approvalId);
  const stopping =
    deferredStop || !!live?.cancelRequested || (cancel.isPending && cancel.variables === runId);
  const stop = () => {
    session.end();
    if (stopping) return;
    if (pending.current) {
      stopRequest.current = pending.current;
      setDeferredStop(true);
    } else if (active && runId) cancel.mutate(runId);
  };
  const candidate = request && pilotCandidate(request.content);
  const launched = searched
    ? quick?.startsWith('open:') && search.data?.ok
    : mine &&
      run?.id === started &&
      run?.status === 'succeeded' &&
      !run.cancelRequested &&
      start.data?.routing?.provider === null &&
      detail?.messages.some(
        (m) =>
          m.runId === started &&
          m.role === 'assistant' &&
          m.content === `Opened ${candidate?.app}.`,
      );
  return {
    confirmedLaunch:
      launched && !stopping && candidate?.intent === 'open_app' ? candidate.app : undefined,
    requestId: request?.id,
    routing:
      mine && !replacing && start.data && start.data.runId === runId
        ? start.data.routing
        : undefined,
    wakeEnabled,
    sessionApp: session.app,
    ready: session.ready,
    endSession: session.end,
    follow(input: PilotRequest, launch?: string) {
      if (active || pending.current || (draft && !searched && !immediate)) return;
      if (
        launch &&
        wakeEnabled &&
        (launch.trim() === input.content.trim() || refersToApp(launch)) &&
        pilotCandidate(input.content)?.intent === 'open_app'
      ) {
        session.end();
        pending.current = input.id;
        start.mutate({ id: input.id, content: input.content, wakeLaunch: true });
        compact();
        return;
      }
      const followUp = session.take(input);
      if (!followUp) return;
      pending.current = input.id;
      start.mutate({ ...input, followUp });
      compact();
    },
    runId,
    conversationId,
    draft: draft && !searched && !immediate,
    search: request &&
      (target || position || immediate || request.suggestedApp) && {
        suggestedApp: request.suggestedApp,
        immediate,
        quick,
        browser: target?.browser ?? preview.data?.browser,
        query: target?.query ?? preview.data?.query,
        position,
        loading: preview.isFetching,
        id: request.id,
        pending: searched && search.isPending,
        result: searched ? search.data : undefined,
        failed: searched && search.isError,
        dismiss: () => {
          void desktopSpeech()
            ?.pilotSearch?.(null)
            .catch(() => undefined);
        },
        approve: () => {
          if (immediate || submitted.current === request.id || search.isPending) return;
          submitted.current = request.id;
          search.mutate(request);
        },
      },
    replacing,
    active,
    waiting,
    approvalId,
    voiceCard:
      waiting && !stopping && live && detail && voiceName
        ? voiceApproval(detail.approvals, live.id, voiceName)
        : null,
    stopping,
    stop,
    status: run?.status,
    error:
      (mine && draft ? start.error?.message : null) ??
      (active && cancel.variables === runId ? cancel.error?.message : null) ??
      run?.error,
    content:
      run && !replacing
        ? detail?.messages.find((m) => m.id === run.userMessageId)?.content
        : request?.content,
    answer:
      run && !replacing
        ? detail?.messages.findLast((m) => m.runId === run.id && m.role === 'assistant')?.content
        : undefined,
    jevEnabled,
    start: (jevRouting: boolean, keepReady = false) => {
      if (
        !draft ||
        !request ||
        request.suggestedApp ||
        terminalRequest(request.content) ||
        target ||
        position ||
        immediate ||
        pending.current
      )
        return;
      if (keepReady) session.begin(request);
      else session.end();
      pending.current = request.id;
      start.mutate({
        id: request.id,
        content: request.content,
        ...(keepReady
          ? { followUp: 'ready' }
          : jevEnabled && jevRouting
            ? { jevRouting: true }
            : {}),
      });
      compact();
    },
  };
}
