import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ProviderId } from '@spark-outpost/contracts';
import { createModelCardsApi, modelCardsKey } from '../api/model-cards.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';

interface SwitchPicksButtonProps {
  provider: ProviderId;
  from: string;
  to: string;
  label: string;
  className?: string;
}

export function SwitchPicksButton({
  provider,
  from,
  to,
  label,
  className,
}: SwitchPicksButtonProps) {
  const modelCardsApi = usePlaceApi(createModelCardsApi);
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => modelCardsApi.switchPicks(provider, { from, to }),
    onSuccess: (cards) => {
      queryClient.setQueryData(modelCardsKey, cards);
      void queryClient.invalidateQueries({
        predicate: (query) => query.queryKey[0] !== modelCardsKey[0],
      });
    },
  });
  return (
    <>
      <button
        type="button"
        className={className ?? 'btn line sm'}
        disabled={mutation.isPending}
        onClick={() => mutation.mutate()}
      >
        {label}
      </button>
      {mutation.isError && (
        <small className="note" role="alert">
          {mutation.error.message}
        </small>
      )}
    </>
  );
}
