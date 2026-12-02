import type { KeyboardEvent } from 'react';
import type { GithubInboxGroup, GithubInboxItem } from '@spark-outpost/contracts';
import { GROUP_LABEL, listSections, sectionOrder } from './github-model.ts';
import { BotsRow, RepoRow } from './GithubFoldRow.tsx';
import { GithubRow } from './GithubRow.tsx';
import { moveBetweenRows } from './row-keys.ts';
import { useFolds } from './use-folds.ts';

interface GithubListProps {
  group: GithubInboxGroup;
  items: GithubInboxItem[];
  openId: string | null;
  now: number;
  onOpen: (item: GithubInboxItem) => void;
}

const EMPTY: Record<GithubInboxGroup, string> = {
  review_requested: 'No one is waiting on your review.',
  needs_fixes: 'None of your pull requests need fixes.',
  ready_to_merge: 'Nothing is ready to merge yet.',
  waiting: 'None of your pull requests are waiting on others.',
  reviewed: 'No open pull request you reviewed is waiting on its author.',
  approved: 'No open pull request you approved is waiting to merge.',
};

const BOTS = '\u0000bots';

export function GithubList({ group, items, openId, now, onOpen }: GithubListProps) {
  const sections = listSections(group, items);
  const open = items.find((item) => item.id === openId);
  const openKey = open && sections.bots.includes(open) ? BOTS : open?.repo;
  const folds = useFolds([BOTS], openId, openKey ? [openKey] : []);
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) =>
    moveBetweenRows(event, sectionOrder(sections), openId, onOpen);

  if (items.length === 0) {
    return (
      <p className="gh-none" role="status">
        {EMPTY[group]}
      </p>
    );
  }

  const rows = (list: readonly GithubInboxItem[], showRepo: boolean) =>
    list.map((item) => (
      <GithubRow
        key={item.id}
        item={item}
        nested
        showRepo={showRepo}
        selected={item.id === openId}
        now={now}
        onOpen={onOpen}
      />
    ));

  return (
    <ul className="gh-rows" aria-label={GROUP_LABEL[group]} onKeyDown={onKeyDown}>
      {sections.repos.flatMap((section) => [
        <RepoRow
          key={`repo:${section.repo}`}
          repo={section.repo}
          items={section.items}
          expanded={!folds.isFolded(section.repo)}
          onToggle={() => folds.toggle(section.repo)}
        />,
        ...(folds.isFolded(section.repo) ? [] : rows(section.items, false)),
      ])}
      {sections.bots.length > 0 && [
        <BotsRow
          key="bots"
          items={sections.bots}
          expanded={!folds.isFolded(BOTS)}
          now={now}
          onToggle={() => folds.toggle(BOTS)}
        />,
        ...(folds.isFolded(BOTS) ? [] : rows(sections.bots, true)),
      ]}
    </ul>
  );
}
