import { RowFolder } from './LinkedFolder.tsx';
import { useId, type KeyboardEvent } from 'react';
import type { GithubInboxItem } from '@spark-outpost/contracts';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { ChevronIcon } from '../ui/icons.tsx';
import { ageLabel, fullDate } from './github-model.ts';
import { RepoRow } from './GithubFoldRow.tsx';
import { PullState, PullTitle } from './GithubRow.tsx';
import { People } from './People.tsx';
import { RowSignals } from './RowMeta.tsx';
import { almostReady, READY_RULE, readySections, reviewWord, waitsOn } from './ready-model.ts';
import { moveBetweenRows } from './row-keys.ts';
import { useFolds } from './use-folds.ts';
import './github-ready.css';

interface GithubReadyListProps {
  items: readonly GithubInboxItem[];
  openId: string | null;
  now: number;
  onOpen: (item: GithubInboxItem) => void;
}

interface RowProps {
  item: GithubInboxItem;
  selected: boolean;
  now: number;
  onOpen: (item: GithubInboxItem) => void;
}

const ALMOST = '\u0000almost';

function RowLine({ item }: { item: GithubInboxItem }) {
  return (
    <span className="gh-pr-line">
      <PullTitle item={item} />
    </span>
  );
}

function ReadyRow({ item, selected, now, onOpen }: RowProps) {
  const review = reviewWord(item);
  const since = item.ready?.since ?? null;
  const chat = item.ready?.chatTitle ?? null;
  return (
    <li className="gh-row nested" data-selected={selected || undefined}>
      <button
        type="button"
        className="gh-main gh-pr"
        data-id={item.id}
        aria-current={selected ? 'true' : undefined}
        title={item.title}
        onClick={() => onOpen(item)}
      >
        <i className="gh-dot" aria-hidden="true" />
        <PullState item={item} />
        <span className="gh-pr-body">
          <RowLine item={item} />
          <span className="gh-meta">
            <span className="gh-meta-item gh-facts-run">
              <span className="gh-num">#{item.number}</span>
              {since && (
                <>
                  {' · ready for '}
                  <time
                    className="gh-age"
                    dateTime={since}
                    title={`Ready since ${fullDate(since)}`}
                  >
                    {ageLabel(since, now)}
                  </time>
                </>
              )}
            </span>
            <RowSignals item={item} />
            <span className="gh-meta-item">
              {review.word}
              <People item={item} logins={item.approvedBy} role="Approved by" size={18} />
            </span>
            {chat && (
              <span className="gh-meta-item gh-from-chat" title={`From chat: ${chat}`}>
                <span className="sr-only">From chat: </span>
                {chat}
              </span>
            )}
          </span>
        </span>
      </button>
      <RowFolder item={item} />
    </li>
  );
}

function AlmostRow({ item, selected, onOpen }: Omit<RowProps, 'now'>) {
  const blocker = item.ready?.blockers[0];
  if (!blocker) return null;
  const waits = waitsOn(item, blocker);
  return (
    <li className="gh-row nested" data-selected={selected || undefined}>
      <button
        type="button"
        className="gh-main gh-pr"
        data-id={item.id}
        aria-current={selected ? 'true' : undefined}
        title={item.title}
        onClick={() => onOpen(item)}
      >
        <i className="gh-dot" aria-hidden="true" />
        <PullState item={item} />
        <span className="gh-pr-body">
          <RowLine item={item} />
          <span className="gh-meta">
            <span className="gh-meta-item gh-num">#{item.number}</span>
            <span className="gh-meta-item gh-waits">
              <b>{waits.label}</b>
              <span className="gh-waits-text">{waits.text}</span>
            </span>
          </span>
        </span>
      </button>
      <RowFolder item={item} />
    </li>
  );
}

export function GithubReadyList({ items, openId, now, onOpen }: GithubReadyListProps) {
  const almostId = useId();
  const sections = readySections(items);
  const ready = sections.flatMap((section) => section.items);
  const almost = almostReady(items);
  const open = items.find((item) => item.id === openId);
  const openKey = open && almost.includes(open) ? ALMOST : open?.repo;
  const folds = useFolds([], openId, openKey ? [openKey] : []);
  const showAlmost = !folds.isFolded(ALMOST);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) =>
    moveBetweenRows(event, [...ready, ...almost], openId, onOpen);

  return (
    <div className="gh-ready" onKeyDown={onKeyDown}>
      <p className="gh-ready-head" role="status">
        <Glyph name="check" size={16} />
        <b>{ready.length} ready to merge</b>
        <span>{READY_RULE}</span>
      </p>
      {ready.length === 0 ? (
        <p className="gh-none">Nothing is ready to merge yet.</p>
      ) : (
        <ul className="gh-rows" aria-label="Ready to merge">
          {sections.flatMap((section) => [
            <RepoRow
              key={`repo:${section.repo}`}
              repo={section.repo}
              items={section.items}
              expanded={!folds.isFolded(section.repo)}
              onToggle={() => folds.toggle(section.repo)}
            />,
            ...(folds.isFolded(section.repo)
              ? []
              : section.items.map((item) => (
                  <ReadyRow
                    key={item.id}
                    item={item}
                    selected={item.id === openId}
                    now={now}
                    onOpen={onOpen}
                  />
                ))),
          ])}
        </ul>
      )}
      {almost.length > 0 && (
        <section className="gh-almost" aria-label="Almost ready">
          <button
            type="button"
            className="gh-sec-t"
            aria-expanded={showAlmost}
            aria-controls={almostId}
            onClick={() => folds.toggle(ALMOST)}
          >
            <ChevronIcon />
            <b>Almost ready</b> <span className="n">{almost.length}</span>
            <span className="gh-sec-hint">each says what it waits on</span>
          </button>
          <ul id={almostId} className="gh-rows" aria-label="Almost ready" hidden={!showAlmost}>
            {showAlmost &&
              almost.map((item) => (
                <AlmostRow
                  key={item.id}
                  item={item}
                  selected={item.id === openId}
                  onOpen={onOpen}
                />
              ))}
          </ul>
        </section>
      )}
    </div>
  );
}
