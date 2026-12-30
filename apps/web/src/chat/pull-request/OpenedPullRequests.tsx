import './pull-requests.css';
import { useQuery } from '@tanstack/react-query';
import { createSetupApi, setupKey } from '../../api/setup.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { PullRequestIcon } from '../rail/RailIcons.tsx';
import { createPrFollowUpApi, prWatchesQueryFor } from './pr-follow-up-api.ts';
import { openedSummary } from './post-open-model.ts';
import { PostOpenLines } from './PullOpenedLines.tsx';
import { openedIn } from './pull-request-model.ts';
import { useDismissed } from '../dock/use-dismissed.ts';
import { PR_DISMISSED } from './pr-card-model.ts';
import { followUpMode } from './use-watch-context.ts';

interface OpenedPullRequestsProps {
  conversationId: string;
  runIds: readonly string[];
}

export function OpenedPullRequests({ conversationId, runIds }: OpenedPullRequestsProps) {
  const prFollowUp = usePlaceApi(createPrFollowUpApi);
  const setup = usePlaceApi(createSetupApi);
  const watches = useQuery({
    ...prWatchesQueryFor(prFollowUp, conversationId),
    select: (list) => openedIn(list.watches, runIds),
    notifyOnChangeProps: ['data'],
  });
  const profile = useQuery({ queryKey: setupKey, queryFn: setup.get }).data?.profile ?? null;
  const [dismissed, dismiss] = useDismissed(PR_DISMISSED, conversationId);
  const opened = watches.data ?? [];
  if (opened.length === 0) return null;
  const mode = profile ? followUpMode(profile) : 'on';
  const summary = openedSummary(opened);
  return (
    <div className="pr-opened-lines">
      <p className="ai-note pr-opened">
        <PullRequestIcon />
        {summary.title}
        {opened.map((watch) => {
          const where = summary.sharedRepo === null ? `${watch.repo} #${watch.number}` : undefined;
          return (
            <a
              key={watch.id}
              href={watch.url}
              target="_blank"
              rel="noopener noreferrer"
              title={where}
              aria-label={where === undefined ? undefined : `#${watch.number} in ${watch.repo}`}
            >
              #{watch.number}
            </a>
          );
        })}
        {summary.sharedRepo !== null && (
          <span className="pr-opened-repo">{summary.sharedRepo}</span>
        )}
      </p>
      <PostOpenLines watches={opened} mode={mode} dismissed={dismissed} onDismiss={dismiss} />
    </div>
  );
}
