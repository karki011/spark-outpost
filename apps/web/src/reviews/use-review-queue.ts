import { useMemo, useState, useLayoutEffect, useRef } from 'react';
import type { GithubInboxItem, GithubLinkedPull } from '@spark-outpost/contracts';
import { useFolds } from '../ui/use-folds.ts';
import {
  findRow,
  mineGroups,
  queryTerms,
  searchGroups,
  toReviewGroups,
  type ReviewsTab,
} from './pull-rows.ts';
import { filterQueue, focusQueue } from './review-queue.ts';

export function useReviewQueue(
  items: GithubInboxItem[] | undefined,
  linked: GithubLinkedPull[] | undefined,
  tab: ReviewsTab,
  query: string,
  openId: string | null,
) {
  const reviewGroups = useMemo(() => toReviewGroups(items ?? [], linked ?? []), [items, linked]);
  const ownGroups = useMemo(() => mineGroups(items ?? []), [items]);
  const focus = useMemo(() => focusQueue(reviewGroups, ownGroups), [reviewGroups, ownGroups]);
  const terms = useMemo(() => queryTerms(query), [query]);
  const searching = terms.length > 0;
  const groups = useMemo(
    () =>
      searching
        ? searchGroups(reviewGroups, ownGroups, terms)
        : tab === 'focus'
          ? focus
          : tab === 'mine'
            ? ownGroups
            : reviewGroups,
    [searching, terms, tab, reviewGroups, ownGroups, focus],
  );
  const [filter, setFilter] = useState('all');
  const shown = useMemo(() => filterQueue(groups, filter), [groups, filter]);
  const rows = useMemo(() => shown.flatMap((group) => group.rows), [shown]);
  const openRow = findRow(reviewGroups, openId) ?? findRow(ownGroups, openId);
  const index = rows.findIndex((row) => row.id === openId);
  const density = useFolds('reviews');
  const compact = density.isOpen('compact', false);
  const scroll = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ id: string; offset: number } | null>(null);
  useLayoutEffect(() => {
    const list = scroll.current;
    if (!list) return;
    const selected = list.querySelector<HTMLElement>('[aria-current="true"]');
    if (!selected || !openId) {
      anchor.current = null;
      return;
    }
    const previous = anchor.current;
    if (!list.clientHeight) {
      anchor.current = null;
      return;
    }
    if (previous?.id === openId) list.scrollTop += selected.offsetTop - previous.offset;
    else selected.scrollIntoView({ block: 'nearest' });
    anchor.current = { id: openId, offset: selected.offsetTop };
  }, [openId, shown, compact]);
  return {
    reviewGroups,
    ownGroups,
    focus,
    terms,
    searching,
    groups,
    filter,
    setFilter,
    shown,
    rows,
    openRow,
    index,
    scroll,
    compact,
    toggleDensity: () => density.toggle('compact', false),
  };
}
