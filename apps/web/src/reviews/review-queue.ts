import { rowCount, type PullRow, type RowGroup } from './pull-rows.ts';
import { isWorking } from './review/review-model.ts';

const filters = [
  { id: 'all', label: 'All statuses' },
  { id: 'attention', label: 'Needs you' },
  { id: 'working', label: 'In progress' },
  { id: 'done', label: 'Completed' },
];

function needsAttention(row: PullRow) {
  const { review, item } = row;
  if (
    row.mine &&
    item &&
    (item.group === 'ready_to_merge' ||
      item.checks === 'failing' ||
      item.changesRequested ||
      item.conflict)
  )
    return true;
  if (review && isWorking(review.state)) return false;
  if (!row.mine && item?.group === 'review_requested') return true;
  if (!review || review.stale) return false;
  return (
    review.state === 'failed' ||
    review.outcome === 'partial' ||
    review.outcome === 'blocked' ||
    review.notChecked > 0 ||
    Boolean(review.counts && (review.counts.high || review.counts.critical))
  );
}

export function filterQueue(groups: RowGroup[], filter: string) {
  if (filter === 'all') return groups;
  const matches = (row: PullRow) => {
    if (filter === 'attention') return needsAttention(row);
    if (filter === 'working') return row.review && isWorking(row.review.state);
    return row.review?.state === 'done';
  };
  return groups
    .map((group) => ({ ...group, rows: group.rows.filter(matches) }))
    .filter((group) => group.rows.length);
}

export function focusQueue(incoming: RowGroup[], own: RowGroup[]) {
  return [...filterQueue(incoming, 'attention'), ...filterQueue(own, 'attention')];
}

export function statusChoices(groups: RowGroup[]) {
  return filters.map(({ id, label }) => ({
    id,
    label: label + ' · ' + rowCount(filterQueue(groups, id)),
  }));
}
