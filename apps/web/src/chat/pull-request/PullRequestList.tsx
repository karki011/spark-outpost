import './pull-requests.css';
import { useId, type ReactNode } from 'react';
import type { PrWatch } from '@spark-outpost/contracts';
import { GitHubIcon } from '../../tasks/TaskIcons.tsx';
import { BranchIcon, ChevronIcon } from '../../ui/icons.tsx';
import { useFolds, type Folded } from '../../ui/use-folds.ts';
import { useChatWorkspace } from '../project/use-chat-workspace.ts';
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
  threadMark,
  type Tone,
} from './pull-request-model.ts';
import { PullDetails } from './PullDetails.tsx';
import { RefreshPullButton } from './RefreshPullButton.tsx';
import { usePullRefresh } from './use-pull-refresh.ts';
import { useWatchContext, type WatchContext } from './use-watch-context.ts';
import { watchIndicator, type WatchState } from './watch-indicator-model.ts';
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

interface OwnPullRowProps extends PullRequestRowProps {
  folds: Folded;
  chatBranch: string | null;
}

const OPEN_STATES: ReadonlySet<WatchState> = new Set(['needs_you', 'agent', 'no_access']);

function startsOpen(
  watch: PrWatch,
  chatBranch: string | null,
  state: WatchState | undefined,
): boolean {
  if (state !== undefined && OPEN_STATES.has(state)) return true;
  return chatBranch !== null && watch.branch === chatBranch;
}

function PullRequestRow({ watch, context, onOpenChat, folds, chatBranch }: OwnPullRowProps) {
  if (watch.thread) return <ThreadPullRow watch={watch} onOpenChat={onOpenChat} />;
  return <OwnPullRow watch={watch} context={context} folds={folds} chatBranch={chatBranch} />;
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

interface ThreadPullRowProps {
  watch: PrWatch;
  onOpenChat?: ((conversationId: string) => void) | undefined;
}

function ThreadPullRow({ watch, onOpenChat }: ThreadPullRowProps) {
  const thread = watch.thread!;
  const mark = threadMark(watch);
  return (
    <li className="prl-item" data-thread={thread.id}>
      <PullTitle watch={watch} />
      <PullFacts watch={watch} />
      <p className="prl-meta">
        {onOpenChat ? (
          <button
            type="button"
            className="btn ghost xs"
            aria-label={`Open thread ${thread.title}`}
            onClick={() => onOpenChat(thread.id)}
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

function OwnPullRow({ watch, context, folds, chatBranch }: OwnPullRowProps) {
  const indicator = watchIndicator(watch, context.contextFor(watch.roundRunId));
  const refresh = usePullRefresh(watch);
  const bodyId = useId();
  const fallback = startsOpen(watch, chatBranch, indicator?.state);
  const open = folds.isOpen(watch.id, fallback);
  return (
    <li className="prl-item">
      <div className="prl-top">
        <PullTitle watch={watch} />
        <button
          type="button"
          className="icon-btn prl-fold"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={`Details for pull request #${watch.number}`}
          onClick={() => folds.toggle(watch.id, fallback)}
        >
          <ChevronIcon />
        </button>
      </div>
      <PullFacts watch={watch}>
        <RefreshPullButton number={watch.number} refresh={refresh} />
      </PullFacts>
      {refresh.problem && (
        <p className="prl-note prl-problem" role="alert">
          {refresh.problem}
        </p>
      )}
      <div id={bodyId} className="prl-body" hidden={!open}>
        {indicator && <WatchDetail indicator={indicator} profile={context.profile} />}
        <PullDetails watch={watch} />
        {watch.unknownReason && indicator?.state !== 'no_access' && (
          <p className="prl-note">{watch.unknownReason}</p>
        )}
        <p className="prl-meta">
          <BranchLine watch={watch} />
          <span>{openedLine(watch.opened, providerName)}</span>
        </p>
      </div>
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
  const folds = useFolds(conversationId);
  const chatBranch = useChatWorkspace(conversationId).data?.current?.branch ?? null;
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
                folds={folds}
                chatBranch={chatBranch}
              />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
