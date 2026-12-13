import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AssistantActs, HomeHandoffResult } from '@spark-outpost/contracts';
import { assistantApi } from '../api/assistant.ts';
import { queryKeys } from '../api/client.ts';
import { teammateKeys } from '../teammates/teammates-api.ts';
import type { HandoffDraft, MentionSpark } from './handoff-model.ts';

interface HandoffInput {
  draft: HandoffDraft;
  campId: string | null;
}

export function useHomeHandoff(acts: AssistantActs, onHanded: () => void) {
  const client = useQueryClient();
  const [pending, setPending] = useState<HandoffDraft | null>(null);
  const [campId, setCampId] = useState<string | null>(null);
  const [handed, setHanded] = useState<HomeHandoffResult | null>(null);
  const run = useMutation({
    mutationFn: ({ draft, campId: projectId }: HandoffInput) =>
      assistantApi.handoff({
        spark: draft.spark.name,
        request: draft.request,
        projectId,
        messageId: draft.messageId,
      }),
    onSuccess: (result) => {
      setPending(null);
      setHanded(result);
      onHanded();
      void client.invalidateQueries({ queryKey: teammateKeys.all });
      void client.invalidateQueries({ queryKey: queryKeys.conversations, exact: true });
    },
  });
  const start = (spark: MentionSpark, request: string) => {
    const draft = { spark, request, messageId: crypto.randomUUID() };
    setHanded(null);
    run.reset();
    if (acts === 'act') run.mutate({ draft, campId: null });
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
    confirm: () => pending && run.mutate({ draft: pending, campId }),
    cancel: () => {
      setPending(null);
      run.reset();
    },
    clearHanded: () => setHanded(null),
  };
}
