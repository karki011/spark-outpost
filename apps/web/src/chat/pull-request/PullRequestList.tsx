import './pull-requests.css';
import type { ReactNode } from 'react';
import type { PrWatch } from '@spark-outpost/contracts';
import { GitHubIcon } from '../../tasks/TaskIcons.tsx';
import { BranchIcon } from '../../ui/icons.tsx';
import { providerName } from '../provider-name.ts';
import {
  branchLine,
  CI_LABELS,
  CI_TONES,
  ciState,
  groupByRepo,
  openedLine,
  PULL_STATE_LABELS,
  pullState,
  reviewLabel,
  subChatMark,
  type Tone,
} from './pull-request-model.ts';
import { PullDetails } from './PullDetails.tsx';
import { RefreshPullButton } from './RefreshPullButton.tsx';
import { usePullRefresh } from './use-pull-refresh.ts';
import { useWatchContext, type WatchContext } from './use-watch-context.ts';
import { watchIndicator } from './watch-indicator-model.ts';
import { WatchDetail } from './WatchIndicator.tsx';

const PILLS: Record<Tone, string> = {
  ok: 'spill ok',
  prog: 'spill prog',
  bad: 'spill bad',
  plain: 'spill',
};

interface PullRequestRowProps {
  watch: PrWatch;
  context: WatchContext;
  onOpenChat?: ((conversationId: string) => void) | undefined;
}

function PullRequestRow({ watch, context, onOpenChat }: PullRequestRowProps) {
  if (watch.subChat) return <SubChatPullRow watch={watch} onOpenChat={onOpenChat} />;
  return <OwnPullRow watch={watch} context={context} />;
}

function PullTitle({ watch }: { watch: PrWatch }) {
  return (
    <a className="prl-title" href={watch.url} target="_blank" rel="noopener noreferrer">
      <GitHubIcon />
      <b>
        <span className="prl-number">#{watch.number}</span> {watch.title ?? 'Pull request'}
      </b>
    </a>
  );
}

function PullFacts({ watch, children }: { watch: PrWatch; children?: ReactNode }) {
  const ci = ciState(watch);
  const review = reviewLabel(watch);
  const neverRead = watch.unknownReason !== null && watch.title === null;
  return (
    <p className="prl-facts">
      {neverRead ? null : <span className="spill">{PULL_STATE_LABELS[pullState(watch)]}</span>}
      <span className={PILLS[CI_TONES[ci]]}>{CI_LABELS[ci]}</span>
      {review && <span>{review}</span>}
      {children}
    </p>
  );
}

function BranchLine({ watch }: { watch: PrWatch }) {
  const branch = branchLine(watch);
  if (!branch) return null;
  return (
    <span className="prl-branch">
      <BranchIcon />
      {branch}
    </span>
  );
}

interface SubChatPullRowProps {
  watch: PrWatch;
  onOpenChat?: ((conversationId: string) => void) | undefined;
}

function SubChatPullRow({ watch, onOpenChat }: SubChatPullRowProps) {
  const subChat = watch.subChat!;
  const mark = subChatMark(watch);
  return (
    <li className="prl-item" data-sub-chat={subChat.id}>
      <PullTitle watch={watch} />
      <PullFacts watch={watch} />
      <p className="prl-meta">
        {onOpenChat ? (
          <button
            type="button"
            className="btn ghost xs"
            aria-label={`Open sub-chat ${subChat.title}`}
            onClick={() => onOpenChat(subChat.id)}
          >
            {mark}
          </button>
        ) : (
          <span>{mark}</span>
        )}
        <BranchLine watch={watch} />
      </p>
    </li>
  );
}

function OwnPullRow({ watch, context }: PullRequestRowProps) {
  const indicator = watchIndicator(watch, context.contextFor(watch.roundRunId));
  const refresh = usePullRefresh(watch);
  return (
    <li className="prl-item">
      <PullTitle watch={watch} />
      <PullFacts watch={watch}>
        <RefreshPullButton number={watch.number} refresh={refresh} />
      </PullFacts>
      {refresh.problem && (
        <p className="prl-note prl-problem" role="alert">
          {refresh.problem}
        </p>
      )}
      {indicator && <WatchDetail indicator={indicator} profile={context.profile} />}
      <PullDetails watch={watch} />
      {watch.unknownReason && indicator?.state !== 'no_access' && (
        <p className="prl-note">{watch.unknownReason}</p>
      )}
      <p className="prl-meta">
        <BranchLine watch={watch} />
        <span>{openedLine(watch.opened, providerName)}</span>
      </p>
    </li>
  );
}

interface PullRequestListProps {
  conversationId: string;
  watches: readonly PrWatch[];
  onOpenChat?: ((conversationId: string) => void) | undefined;
}

export function PullRequestList(props: PullRequestListProps) {
  if (props.watches.length === 0) return null;
  return <PullRequestGroups {...props} />;
}

function PullRequestGroups({ conversationId, watches, onOpenChat }: PullRequestListProps) {
  const context = useWatchContext(conversationId);
  return (
    <section className="prl" aria-label="Pull requests">
      {groupByRepo(watches).map((group) => (
        <div key={group.repo} className="prl-group">
          <h3 className="prl-repo">
            {group.repo}
            {group.outside && <span className="prl-outside">outside</span>}
          </h3>
          <ul aria-label={`Pull requests in ${group.repo}`}>
            {group.pulls.map((watch) => (
              <PullRequestRow
                key={watch.id}
                watch={watch}
                context={context}
                onOpenChat={onOpenChat}
              />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
