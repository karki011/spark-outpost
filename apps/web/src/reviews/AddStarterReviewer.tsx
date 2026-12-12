import { useMutation, useQueryClient } from '@tanstack/react-query';
import { TEAMMATE_STARTERS, starterRequest } from '@spark-outpost/contracts';
import { teammateKeys, teammatesApi } from '../teammates/teammates-api.ts';
import type { ReviewerOption } from './review-settings-model.ts';

const REVIEWER_STARTER = TEAMMATE_STARTERS.find((starter) => starter.id === 'pip');

export function AddStarterReviewer({ onPicked }: { onPicked: (reviewer: ReviewerOption) => void }) {
  const client = useQueryClient();
  const add = useMutation({
    mutationFn: () => teammatesApi.create(starterRequest(REVIEWER_STARTER!)),
    onSuccess: async (spark) => {
      await client.invalidateQueries({ queryKey: teammateKeys.all });
      onPicked({ kind: 'spark', id: spark.id, name: spark.name, detail: spark.role });
    },
  });
  if (!REVIEWER_STARTER) return null;
  return (
    <>
      <button
        type="button"
        className="btn primary sm"
        disabled={add.isPending}
        onClick={() => add.mutate()}
      >
        Add {REVIEWER_STARTER.name}, the {REVIEWER_STARTER.role.toLowerCase()}
      </button>
      {add.error && (
        <small className="rv-error" role="alert">
          {add.error.message}
        </small>
      )}
    </>
  );
}
