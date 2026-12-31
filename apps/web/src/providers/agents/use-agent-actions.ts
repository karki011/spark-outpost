import { useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  CustomAgent,
  CustomAgentTestResult,
  UpdateCustomAgentRequest,
} from '@spark-outpost/contracts';
import { ApiError } from '../../api/client.ts';
import {
  agentInstallsKey,
  installedAgentsKey,
  registryAgentsKey,
} from '../../api/agent-installs.ts';
import { createCustomAgentsApi, customAgentsKey } from '../../api/custom-agents.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import type { AgentDraft } from './AgentCommandForm.tsx';

function messageOf(error: unknown): string | null {
  if (!error) return null;
  return error instanceof ApiError ? error.message : 'Something went wrong. Try again.';
}

function savedChange(agent: CustomAgent, draft: AgentDraft): UpdateCustomAgentRequest {
  return agent.source === 'registry' ? { name: draft.name, env: draft.env } : draft;
}

export type AgentActions = ReturnType<typeof useAgentActions>;

export function useAgentActions(agent: CustomAgent | null, onCreated: (id: string) => void) {
  const queryClient = useQueryClient();
  const customAgentsApi = usePlaceApi(createCustomAgentsApi);
  const refresh = () => queryClient.invalidateQueries({ queryKey: customAgentsKey, exact: true });
  const keep = (saved: CustomAgent) =>
    queryClient.setQueryData<readonly CustomAgent[]>(customAgentsKey, (list = []) =>
      list.some((entry) => entry.id === saved.id)
        ? list.map((entry) => (entry.id === saved.id ? saved : entry))
        : [...list, saved],
    );

  const keepTested = (tested: CustomAgentTestResult) => keep(tested.agent);

  const test = useMutation({
    mutationFn: (id: string) => customAgentsApi.test(id),
    onSuccess: keepTested,
    onSettled: refresh,
  });

  const signIn = useMutation({
    mutationFn: (methodId: string) => customAgentsApi.authenticate(agent!.id, methodId),
    onSuccess: keepTested,
    onSettled: refresh,
  });

  const cancelSignIn = () => {
    signIn.reset();
    void customAgentsApi.cancelAuthenticate(agent!.id).catch(() => undefined);
  };

  const save = useMutation({
    mutationFn: (draft: AgentDraft) =>
      agent
        ? customAgentsApi.update(agent.id, savedChange(agent, draft))
        : customAgentsApi.create(draft),
    onSuccess: (saved) => {
      keep(saved);
      if (!agent) onCreated(saved.id);
      test.mutate(saved.id);
    },
  });

  const update = useMutation({
    mutationFn: (change: UpdateCustomAgentRequest) => customAgentsApi.update(agent!.id, change),
    onSuccess: keep,
    onError: refresh,
  });

  const remove = useMutation({
    mutationFn: () => customAgentsApi.remove(agent!.id),
    onSettled: () => {
      for (const queryKey of [installedAgentsKey, registryAgentsKey, agentInstallsKey]) {
        void queryClient.invalidateQueries({ queryKey });
      }
      return refresh();
    },
  });

  return {
    test,
    signIn,
    cancelSignIn,
    save,
    update,
    remove,
    saveError: messageOf(save.error),
    testError: messageOf(test.error ?? signIn.error),
    updateError: messageOf(update.error),
  };
}
