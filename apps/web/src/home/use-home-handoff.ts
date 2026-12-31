import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AssistantActs, HomeHandoffResult } from '@spark-outpost/contracts';
import { createAssistantApi } from '../api/assistant.ts';
import { ApiError, queryKeys } from '../api/client.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { teammateKeys } from '../teammates/teammates-api.ts';
import type { HandoffDraft, MentionSpark } from './handoff-model.ts';

interface HandoffInput {
  draft: HandoffDraft;
  campId: string | null;
}

interface HandoffStart {
  spark: MentionSpark;
  request: string;
  text: string;
  spoken: boolean;
}

const CONFIRM_AGAIN_STATUS = 409;

export function useHomeHandoff(acts: AssistantActs, onHanded: (submittedText: string) => void) {
  const client = useQueryClient();
  const assistantApi = usePlaceApi(createAssistantApi);
  const [pending, setPending] = useState<HandoffDraft | null>(null);
  const [campId, setCampId] = useState<string | null>(null);
  const [handed, setHanded] = useState<HomeHandoffResult | null>(null);
  const inFlight = useRef(false);
  const keptId = useRef<{ key: string; messageId: string } | null>(null);
  const run = useMutation({
    mutationFn: ({ draft, campId: projectId }: HandoffInput) =>
      assistantApi.handoff({
        sparkId: draft.spark.id,
        spark: draft.spark.name,
        request: draft.request,
        projectId,
        messageId: draft.messageId,
        spoken: draft.spoken,
      }),
    onSuccess: (result, { draft }) => {
      keptId.current = null;
      setPending(null);
      setCampId(null);
      setHanded(result);
      onHanded(draft.text);
      void client.invalidateQueries({ queryKey: teammateKeys.all });
      void client.invalidateQueries({ queryKey: queryKeys.conversations, exact: true });
    },
    onError: (error) => {
      if (!(error instanceof ApiError) || error.status !== CONFIRM_AGAIN_STATUS) return;
      keptId.current = null;
      setPending(null);
      setCampId(null);
      void client.invalidateQueries({ queryKey: teammateKeys.all });
    },
    onSettled: () => {
      inFlight.current = false;
    },
  });
  const send = (input: HandoffInput) => {
    if (inFlight.current) return;
    inFlight.current = true;
    run.mutate(input);
  };
  const start = ({ spark, request, text, spoken }: HandoffStart) => {
    if (inFlight.current) return;
    const key = `${spark.id}\n${request}`;
    if (keptId.current?.key !== key) keptId.current = { key, messageId: crypto.randomUUID() };
    const draft = { spark, request, text, spoken, messageId: keptId.current.messageId };
    setHanded(null);
    setCampId(null);
    run.reset();
    if (acts === 'act') send({ draft, campId: null });
    else setPending(draft);
  };
  return {
    pending,
    campId,
    handed,
    busy: run.isPending,
    failure: run.error?.message ?? null,
    start,
    setCampId,
    confirm: () => {
      if (pending) send({ draft: pending, campId });
    },
    cancel: () => {
      setPending(null);
      setCampId(null);
      run.reset();
    },
    clearHanded: () => setHanded(null),
  };
}
