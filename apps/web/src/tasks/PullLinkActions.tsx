import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { TaskLink } from '@spark-outpost/contracts';
import { requestChat } from '../app/chat-request.ts';
import { createPrFollowUpApi, prWatchesKey } from '../chat/pull-request/pr-follow-up-api.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import type { useAdoptPull } from '../chat/project/adopt-api.ts';
import { taskKeys } from './task-api.ts';

const PULL_NUMBER = /\/pull\/(\d+)(?:[/?#]|$)/;

function pullNumber(url: string): number | null {
  const match = PULL_NUMBER.exec(url);
  return match ? Number(match[1]) : null;
}

type Adopt = ReturnType<typeof useAdoptPull>;

export function useTrackPull(taskId: string, conversationId: string) {
  const queryClient = useQueryClient();
  const prFollowUpApi = usePlaceApi(createPrFollowUpApi);
  return useMutation({
    mutationFn: (url: string) => prFollowUpApi.track(conversationId, url),
    onSuccess: (list) => queryClient.setQueryData(prWatchesKey(conversationId), list),
    onSettled: () => queryClient.invalidateQueries({ queryKey: taskKeys.task(taskId) }),
  });
}

type Track = ReturnType<typeof useTrackPull>;

interface PullLinkActionsProps {
  link: TaskLink;
  adopt: Adopt;
  canAdopt: boolean;
  adopted: number | null;
  track: Track;
  canTrack: boolean;
}

export function PullLinkActions({
  link,
  adopt,
  canAdopt,
  adopted,
  track,
  canTrack,
}: PullLinkActionsProps) {
  const number = pullNumber(link.url);
  const owner = link.pull?.openedIn ?? null;
  if (owner) {
    return (
      <div className="lwork">
        <button
          type="button"
          className="btn line sm"
          aria-label={`Opened in ${owner.title}, open that chat`}
          onClick={() => requestChat(owner.conversationId)}
        >
          Opened in {owner.title}
        </button>
      </div>
    );
  }
  if (number === null) return null;
  const offerAdopt = canAdopt && adopted !== number;
  const offerTrack = canTrack && link.pull?.trackable === true;
  if (!offerAdopt && !offerTrack) return null;
  return (
    <div className="lwork lacts">
      {offerTrack && (
        <button
          type="button"
          className="btn line sm"
          aria-label={`Track pull request #${number} in this chat`}
          disabled={track.isPending}
          onClick={() => track.mutate(link.url)}
        >
          Track here
        </button>
      )}
      {offerAdopt && (
        <button
          type="button"
          className="btn line sm"
          aria-label={`Work on pull request #${number} in this chat`}
          disabled={adopt.isPending}
          onClick={() => adopt.mutate({ number, url: link.url })}
        >
          Work on it here
        </button>
      )}
    </div>
  );
}

export function TrackResult({ track }: { track: Track }) {
  if (!track.error) return null;
  return (
    <p className="wnote bad" role="alert">
      {track.error.message}
    </p>
  );
}
