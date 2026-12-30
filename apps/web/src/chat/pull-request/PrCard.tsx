import './pr-card.css';
import { useQuery } from '@tanstack/react-query';
import type { PrWatch } from '@spark-outpost/contracts';
import { PullClosing } from './PullClosing.tsx';
import { PullCheck } from './PrCheckIn.tsx';
import { BellIcon, XIcon } from '../../ui/icons.tsx';
import { DockItem } from '../dock/DockItem.tsx';
import { useDismissed } from '../dock/use-dismissed.ts';
import { LineTotals } from '../changes/FileChangeList.tsx';
import { PullRequestIcon } from '../rail/RailIcons.tsx';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { createPrFollowUpApi, prWatchesQueryFor } from './pr-follow-up-api.ts';
import {
  dismissKey,
  GROUP_OVER,
  PR_DISMISSED,
  groupLine,
  rowFacts,
  rowSummary,
  shownPulls,
} from './pr-card-model.ts';
import {
  lineChange,
  lineChangeLabel,
  PULL_STATE_LABELS,
  pullState,
  repoLabels,
} from './pull-request-model.ts';
import { CLEAN_LINE } from './post-open-model.ts';
import { PostOpenLines } from './PullOpenedLines.tsx';
import { PullPanel } from './PullPanel.tsx';
import { ReadyListLink } from './ReadyListLink.tsx';
import { RefreshPullButton } from './RefreshPullButton.tsx';
import { usePullRefresh } from './use-pull-refresh.ts';
import { useWatchContext, type WatchContext } from './use-watch-context.ts';
import { watchIndicator, watchLabel } from './watch-indicator-model.ts';
import { WatchMark } from './WatchIndicator.tsx';

interface PrRowProps {
  watch: PrWatch;
  repo: string;
  nested?: boolean;
  context: WatchContext;
  dismissed: ReadonlySet<string>;
  onDismiss: (key: string) => void;
  onOpenLinks: (() => void) | null;
}

function PrRow(props: PrRowProps) {
  const { watch, context, dismissed, onDismiss } = props;
  return (
    <>
      <PrRowItem {...props} />
      {watch.opened.runId === null && (
        <PostOpenLines
          watches={[watch]}
          mode={context.mode}
          dismissed={dismissed}
          onDismiss={onDismiss}
        />
      )}
    </>
  );
}

const closingKey = (watch: PrWatch) =>
  watch.id +
  ':closing:' +
  watch.headSha +
  ':' +
  watch.rounds +
  ':' +
  (watch.closing?.ready ? 'ready' : watch.closing?.capped ? 'cap' : 'score');

function PrRowItem({
  watch,
  dismissed,
  repo,
  nested = false,
  context,
  onDismiss,
  onOpenLinks,
}: PrRowProps) {
  const state = pullState(watch);
  const showClean = watch.clean && (!watch.closing || dismissed.has(closingKey(watch)));
  const lines = lineChange(watch);
  const refresh = usePullRefresh(watch);
  const indicator = watchIndicator(watch, context.contextFor(watch.roundRunId));
  const name = `Pull request ${watch.repo}#${watch.number}`;
  return (
    <DockItem
      icon={<PullRequestIcon />}
      className={`prc-item ${state}${nested ? ' nested' : ''}`}
      label={name}
      toggleLabel={`${name} details`}
      row={
        <>
          <a className="prc-num" href={watch.url} target="_blank" rel="noopener noreferrer">
            #{watch.number}
          </a>
          <span className="prc-repo" title={watch.title ?? undefined}>
            {repo}
          </span>
          {watch.title && <span className="sr-only">{watch.title}</span>}
          <span className="prc-lines" title={watch.title ?? undefined}>
            {lines && (
              <>
                <span aria-hidden="true">
                  <LineTotals added={lines.added} removed={lines.removed} />
                </span>
                <span className="sr-only">{lineChangeLabel(lines)}</span>
              </>
            )}
          </span>
          <span className="prc-facts">
            {rowFacts(watch).map((fact) => (
              <span key={`${fact.key} ${fact.text}`} className={`prc-fact ${fact.tone}`}>
                {fact.text}
              </span>
            ))}
          </span>
          {indicator && <WatchMark indicator={indicator} />}
          <span key={state} className={`prc-state ${state}`}>
            {PULL_STATE_LABELS[state]}
          </span>
        </>
      }
      note={refresh.problem}
      status={showClean ? CLEAN_LINE : null}
      statusAction={showClean ? <ReadyListLink /> : null}
      trailing={
        <>
          <RefreshPullButton number={watch.number} refresh={refresh} />
          {watch.prState !== 'open' && (
            <button
              type="button"
              className="prc-x"
              aria-label={`Dismiss pull request #${watch.number}`}
              onClick={() => onDismiss(dismissKey(watch))}
            >
              <XIcon />
            </button>
          )}
        </>
      }
      panel={
        <PullPanel
          watch={watch}
          indicator={indicator}
          profile={context.profile}
          onOpenLinks={onOpenLinks}
        />
      }
    />
  );
}

function announced(watch: PrWatch, mode: WatchContext['mode']): string {
  const clean = watch.clean ? CLEAN_LINE : '';
  return [rowSummary(watch), watchLabel(watch, mode), clean].filter(Boolean).join(', ');
}

interface PrCardProps {
  conversationId: string;
  onOpenLinks: (() => void) | null;
}

export function PrCard({ conversationId, onOpenLinks }: PrCardProps) {
  const prFollowUp = usePlaceApi(createPrFollowUpApi);
  const watches = useQuery(prWatchesQueryFor(prFollowUp, conversationId)).data?.watches;
  const [dismissed, dismiss] = useDismissed(PR_DISMISSED, conversationId);
  const shown = shownPulls(watches ?? [], dismissed);
  const latest = watches
    ?.flatMap(
      (w) =>
        w.checkResults?.filter((r) => !r.quiet).map((r) => ({ ...r, url: w.url, watchId: w.id })) ??
        [],
    )
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  const pending = watches?.filter((w) => w.checkIn && !w.checkIn.finished) ?? [];
  if (!shown.length && !latest && !pending.length) return null;
  return (
    <>
      {shown.map((w) => {
        const key = closingKey(w);
        return w.closing && !dismissed.has(key) ? (
          <PullClosing key={key} watch={w} onDismiss={() => dismiss(key)} />
        ) : null;
      })}
      {pending.length > 0 && (
        <div className="prc follow-pending">
          {pending.map((w) => (
            <PullCheck key={w.id} watch={w} inline />
          ))}
        </div>
      )}
      {latest &&
        !pending.some((w) => w.id === latest.watchId && w.checkIn?.timing.kind !== 'weekdays') &&
        !dismissed.has(latest.id) && (
          <div className="prc pr-check-result" role="status">
            <a href={latest.url} target="_blank" rel="noreferrer">
              <span className="follow-label">
                <BellIcon />
                Follow-up{' '}
                <time dateTime={latest.at}>
                  {new Date(latest.at).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                  {latest.late ? ' · Late' : ''}
                </time>
              </span>
              <span>{latest.message}</span>
            </a>
            <button
              type="button"
              className="btn ghost xs"
              aria-label="Dismiss follow-up result"
              onClick={() => dismiss(latest.id)}
            >
              <XIcon />
            </button>
          </div>
        )}
      {shown.length > 0 && (
        <PrRows
          conversationId={conversationId}
          shown={shown}
          dismissed={dismissed}
          onDismiss={dismiss}
          onOpenLinks={onOpenLinks}
        />
      )}
    </>
  );
}

interface PrRowsProps extends PrCardProps {
  shown: readonly PrWatch[];
  dismissed: ReadonlySet<string>;
  onDismiss: (key: string) => void;
}

function PrRows({ conversationId, shown, dismissed, onDismiss, onOpenLinks }: PrRowsProps) {
  const context = useWatchContext(conversationId);
  const grouped = shown.length > GROUP_OVER;
  const count = `${shown.length} pull requests`;
  const line = grouped ? groupLine(shown) : '';
  const repos = repoLabels(shown);
  return (
    <section className="prc" aria-label="PR status">
      <p className="sr-only" role="status">
        {grouped ? `${count}${line ? `: ${line}` : ''}` : announced(shown[0]!, context.mode)}
      </p>
      {grouped ? (
        <DockItem
          icon={<PullRequestIcon />}
          className="prc-item group"
          label={count}
          toggleLabel={`${count}, details`}
          row={
            <>
              <span className="prc-title">{count}</span>
              <span className="prc-facts">
                <span key={line} className="prc-fact plain">
                  {line}
                </span>
              </span>
            </>
          }
          panel={shown.map((watch) => (
            <PrRow
              key={watch.id}
              watch={watch}
              repo={repos.get(watch.repo) ?? watch.repo}
              nested
              context={context}
              dismissed={dismissed}
              onDismiss={onDismiss}
              onOpenLinks={onOpenLinks}
            />
          ))}
        />
      ) : (
        shown.map((watch) => (
          <PrRow
            key={watch.id}
            watch={watch}
            repo={repos.get(watch.repo) ?? watch.repo}
            context={context}
            dismissed={dismissed}
            onDismiss={onDismiss}
            onOpenLinks={onOpenLinks}
          />
        ))
      )}
    </section>
  );
}
