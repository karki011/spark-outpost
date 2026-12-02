import { useState, type KeyboardEvent } from 'react';
import type { GithubInboxGroup, GithubInboxItem } from '@spark-outpost/contracts';
import { GROUP_LABEL, listSections, sectionOrder } from './github-model.ts';
import { BotsRow, GithubRow, RepoRow } from './GithubRow.tsx';
import { moveBetweenRows } from './row-keys.ts';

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

function initiallyFolded(): Set<string> {
  return new Set([BOTS]);
}

export function GithubList({ group, items, openId, now, onOpen }: GithubListProps) {
  const [folded, setFolded] = useState(initiallyFolded);
  const [shownFor, setShownFor] = useState<string | null>(null);
  const sections = listSections(group, items);
  if (openId !== shownFor) {
    setShownFor(openId);
    const open = items.find((item) => item.id === openId);
    const key = open && sections.bots.includes(open) ? BOTS : open?.repo;
    if (key && folded.has(key))
      setFolded((current) => new Set([...current].filter((entry) => entry !== key)));
  }
  const toggle = (key: string) =>
    setFolded((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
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
          expanded={!folded.has(section.repo)}
          onToggle={() => toggle(section.repo)}
        />,
        ...(folded.has(section.repo) ? [] : rows(section.items, false)),
      ])}
      {sections.bots.length > 0 && [
        <BotsRow
          key="bots"
          items={sections.bots}
          expanded={!folded.has(BOTS)}
          now={now}
          onToggle={() => toggle(BOTS)}
        />,
        ...(folded.has(BOTS) ? [] : rows(sections.bots, true)),
      ]}
    </ul>
  );
}
