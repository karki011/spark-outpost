import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ProviderCardsView } from '@spark-outpost/contracts';
import { queryKeys, useApi, type Api } from '../api/client.ts';
import { modelCardsKey } from '../api/model-cards.ts';
import { SpinnerIcon, WarnIcon } from '../ui/icons.tsx';
import { CHECK_FAILED, CHECKING_LABEL, CHECK_LABEL, checkResult } from './model-check.ts';

async function failedLabels(api: Api, providers: readonly ProviderCardsView[]): Promise<string[]> {
  const results = await Promise.allSettled(
    providers.map((view) => api.getCapabilities(view.provider.provider, true)),
  );
  return providers
    .filter((_, index) => results[index]!.status === 'rejected')
    .map((view) => view.provider.label);
}

export function useCheckModels(providers: readonly ProviderCardsView[]) {
  const api = useApi();
  const queryClient = useQueryClient();
  const connected = providers.filter((view) => view.connected);
  const check = useMutation({
    mutationFn: async () => {
      const failed = await failedLabels(api, connected);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: modelCardsKey }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allCapabilities }),
      ]);
      return failed;
    },
  });
  return { check, available: connected.length > 0 };
}

type CheckState = ReturnType<typeof useCheckModels>['check'];

export function CheckModelsButton({ check }: { check: CheckState }) {
  const start = () => {
    if (!check.isPending) check.mutate();
  };
  return (
    <button
      type="button"
      className="btn line sm mc-check"
      aria-disabled={check.isPending}
      onClick={start}
    >
      {check.isPending && <SpinnerIcon />}
      {check.isPending ? CHECKING_LABEL : CHECK_LABEL}
    </button>
  );
}

export function CheckModelsStatus({ check }: { check: CheckState }) {
  const failed = check.isSuccess ? check.data : null;
  const bad = check.isError || (failed !== null && failed.length > 0);
  return (
    <p className={`set-hint mc-check-status${bad ? ' bad' : ''}`} role="status" aria-live="polite">
      {bad && <WarnIcon />}
      {failed && checkResult(failed)}
      {check.isError && CHECK_FAILED}
    </p>
  );
}
