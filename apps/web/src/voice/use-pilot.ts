import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isTerminalRunStatus, type PilotRequest } from '@spark-outpost/contracts';
import { assistantApi, assistantKeys } from '../api/assistant.ts';
import { invalidateChatDetail } from '../api/chat-detail.ts';
import { api } from '../api/client.ts';
import { useAssistantChat } from '../ask/use-ask.ts';
import { islandKeys } from '../island/island-api.ts';

export function pilotInstruction(text: string): string | null {
  const match =
    /^(?:(?:hey\s+)?spark[,.:!]?\s+)?(?:please\s+)?pilot\s+mode(?=$|[\s,.:!?-])[\s,.:!?-]*/i.exec(
      text.trim(),
    );
  return match ? text.trim().slice(match[0].length) : null;
}

export function pilotCorrection(text: string): string | null {
  const spoken = text.trim().replace(/^(?:hey\s+)?spark[,.:!]?\s+/i, '');
  if (/^(?:never\s*mind|cancel that|stop pilot|forget it|stop|cancel|wait)[.!?]*$/i.test(spoken))
    return '';
  const task = pilotInstruction(spoken);
  if (task !== null) return task || null;
  const change =
    /^(?:actually|instead|change of plans|scratch that|i changed my mind|no[, ]+instead|stop[, ]+instead)[\s,.:!?—-]+(.+)$/i.exec(
      spoken,
    );
  if (!change) return null;
  const next = change[1]!.trim();
  if (/^(?:never\s*mind|stop|cancel|cancel that|forget it)[.!?]*$/i.test(next)) return '';
  return pilotInstruction(next) ?? next;
}

export type PilotModel = ReturnType<typeof usePilot>;

export function usePilot(
  request: Pick<PilotRequest, 'id' | 'content'> | null,
  compact: () => void,
  jevEnabled: boolean,
) {
  const client = useQueryClient();
  const { id, detail } = useAssistantChat();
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
    mutationFn: assistantApi.pilot,
    onSuccess: ({ runId, conversationId }, input) => {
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
  const replacing = active && !!request && !mine && run?.userMessageId !== request.id;
  const approvalId =
    live && detail?.approvals.find((a) => a.runId === live.id && a.status === 'pending')?.id;
  const waiting = !replacing && (live?.status === 'awaiting_approval' || !!approvalId);
  const stopping =
    deferredStop || !!live?.cancelRequested || (cancel.isPending && cancel.variables === runId);
  const stop = () => {
    if (stopping) return;
    if (pending.current) {
      stopRequest.current = pending.current;
      setDeferredStop(true);
    } else if (active && runId) cancel.mutate(runId);
  };
  return {
    runId,
    conversationId,
    draft,
    replacing,
    active,
    waiting,
    approvalId,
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
    start: (jevRouting: boolean) => {
      if (!draft || !request || pending.current) return;
      pending.current = request.id;
      start.mutate({
        id: request.id,
        content: request.content,
        ...(jevEnabled && jevRouting ? { jevRouting: true } : {}),
      });
      compact();
    },
  };
}
