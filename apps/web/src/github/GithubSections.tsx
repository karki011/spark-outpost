import { useId, type KeyboardEvent } from 'react';
import type { GithubInboxGroup, GithubInboxItem } from '@spark-outpost/contracts';
import { ChevronIcon } from '../ui/icons.tsx';
import { tileLine } from './github-model.ts';
import {
  allSections,
  botsKey,
  FOLDED_SECTIONS,
  foldsOf,
  SECTION_LABEL,
  type GroupSection,
} from './github-views.ts';
import { BotsRow } from './GithubFoldRow.tsx';
import { GithubRow } from './GithubRow.tsx';
import { moveBetweenRows } from './row-keys.ts';
import { useFolds, type Folds } from './use-folds.ts';

interface GithubSectionsProps {
  showRepo: boolean;
  grouped: Record<GithubInboxGroup, GithubInboxItem[]>;
  openId: string | null;
  now: number;
  onOpen: (item: GithubInboxItem) => void;
}

interface SectionProps {
  showRepo: boolean;
  section: GroupSection;
  folds: Folds;
  openId: string | null;
  now: number;
  onOpen: (item: GithubInboxItem) => void;
}

function Section({ showRepo, section, folds, openId, now, onOpen }: SectionProps) {
  const id = useId();
  const label = SECTION_LABEL[section.group];
  const expanded = !folds.isFolded(section.group);
  const bots = botsKey(section.group);
  const showBots = !folds.isFolded(bots);
  const hint = tileLine(section.group, [...section.items, ...section.bots], now);
  const row = (item: GithubInboxItem) => (
    <GithubRow
      key={item.id}
      item={item}
      showRepo={showRepo}
      selected={item.id === openId}
      now={now}
      onOpen={onOpen}
    />
  );
  return (
    <section className="gh-section" aria-label={label}>
      <div className="gh-sec-h">
        <button
          type="button"
          className="gh-sec-t"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => folds.toggle(section.group)}
        >
          <ChevronIcon />
          <b>{label}</b> <span className="n">{section.count}</span>
        </button>
        {hint && <span className="gh-sec-hint">{hint}</span>}
      </div>
      <ul id={id} className="gh-rows" aria-label={label} hidden={!expanded}>
        {expanded && section.items.map(row)}
        {expanded && section.bots.length > 0 && (
          <>
            <BotsRow
              items={section.bots}
              expanded={showBots}
              now={now}
              onToggle={() => folds.toggle(bots)}
            />
            {showBots && section.bots.map(row)}
          </>
        )}
      </ul>
    </section>
  );
}

export function GithubSections({ showRepo, grouped, openId, now, onOpen }: GithubSectionsProps) {
  const sections = allSections(grouped);
  const order = sections.flatMap((section) => [...section.items, ...section.bots]);
  const open = order.find((item) => item.id === openId);
  const folds = useFolds(
    [...FOLDED_SECTIONS, botsKey('review_requested')],
    openId,
    foldsOf(open, sections),
  );
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) =>
    moveBetweenRows(event, order, openId, onOpen);

  if (sections.length === 0) {
    return (
      <p className="gh-none" role="status">
        No open pull request needs you.
      </p>
    );
  }

  return (
    <div className="gh-sections" onKeyDown={onKeyDown}>
      {sections.map((section) => (
        <Section
          key={section.group}
          showRepo={showRepo}
          section={section}
          folds={folds}
          openId={openId}
          now={now}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}
