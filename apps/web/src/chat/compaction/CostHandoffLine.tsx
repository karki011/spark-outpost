import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  costHandoffSchema,
  isTerminalRunStatus,
  costHandoffResultSchema,
  type ConversationDetail,
  type CostHandoffChoice,
} from '@spark-outpost/contracts';
import { queryKeys } from '../../api/client.ts';
import { createSetupApi, setupKey } from '../../api/setup.ts';
import { usePlaceApi, usePlaceConnection } from '../../places/PlaceScope.tsx';
import { compactCost } from '../../usage/format.ts';
import { createPrFollowUpApi, prWatchesQueryFor } from '../pull-request/pr-follow-up-api.ts';

interface Props {
  detail: ConversationDetail;
  onOpenChat: (id: string) => void;
}

export function CostHandoffLine({ detail, onOpenChat }: Props) {
  const setupApi = usePlaceApi(createSetupApi);
  const threshold = useQuery({
    queryKey: setupKey,
    queryFn: setupApi.get,
    select: (data) => data.profile.handoffUsd,
  }).data;
  const latest = detail.runs.at(-1);
  const usd = detail.usageTotals.costUsd;
  if (
    !threshold ||
    usd === null ||
    Math.round(usd * 1e6) / 1e6 < threshold ||
    detail.queue?.length ||
    detail.conversation.archivedAt ||
    latest?.status !== 'succeeded' ||
    detail.runs.some((run) => !isTerminalRunStatus(run.status))
  )
    return null;
  return <Suggestion key={latest.id} detail={detail} runId={latest.id} onOpenChat={onOpenChat} />;
}

function Suggestion({ detail, runId, onOpenChat }: Props & { runId: string }) {
  const client = useQueryClient();
  const { request } = usePlaceConnection();
  const prFollowUpApi = usePlaceApi(createPrFollowUpApi);
  const chat = detail.conversation.id;
  const merged = useQuery({
    ...prWatchesQueryFor(prFollowUpApi, chat),
    select: (list) =>
      list.watches.filter((watch) => watch.prState === 'merged').map((watch) => watch.id),
  }).data;
  const url = '/conversations/' + chat + '/cost-handoff';
  const key = [
    ...queryKeys.conversation(chat),
    'cost-handoff',
    runId,
    merged,
    detail.usageTotals.costUsd,
  ];
  const offer = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => request(costHandoffSchema.nullable(), url, { signal }),
    retry: false,
  }).data;
  const choice = useMutation({
    mutationFn: (action: CostHandoffChoice['action']) =>
      request(costHandoffResultSchema, url, {
        method: 'POST',
        body: JSON.stringify({ runId, action }),
      }),
    onSuccess: ({ conversationId }) => {
      client.setQueryData(key, null);
      if (conversationId) {
        void client.invalidateQueries({ queryKey: queryKeys.conversations, exact: true });
      }
    },
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.conversation(chat) }),
  });
  if (!offer || offer.runId !== runId) return null;
  const cost = compactCost(offer.costUsd, detail.usageTotals.costSource);
  return (
    <div className="cost-handoff">
      <span>
        This chat has used {cost} and{' '}
        {offer.pull ? `PR #${offer.pull} just merged` : 'the plan is complete'}.
      </span>
      <button
        type="button"
        className="btn ghost xs"
        disabled={choice.isPending}
        onClick={() =>
          choice.mutate('start', {
            onSuccess: ({ conversationId }) => {
              if (conversationId) onOpenChat(conversationId);
            },
          })
        }
      >
        {choice.isPending && choice.variables === 'start'
          ? 'Preparing handoff…'
          : 'Start a new chat with a handoff'}
      </button>
      <button
        type="button"
        className="btn ghost xs"
        disabled={choice.isPending}
        onClick={() => choice.mutate('keep')}
      >
        Keep going
      </button>
      {choice.error && <span role="alert">{choice.error.message}</span>}
    </div>
  );
}
