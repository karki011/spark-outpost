import { rowCount, type PullRow, type RowGroup } from './pull-rows.ts';
import { isWorking } from './review/review-model.ts';

const filters = [
  { id: 'all', label: 'All statuses' },
  { id: 'attention', label: 'Needs you' },
  { id: 'running', label: 'Reviewing' },
  { id: 'queued', label: 'Queued' },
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
    return row.review?.state === filter;
  };
  return groups
    .map((group) => ({ ...group, rows: group.rows.filter(matches) }))
    .filter((group) => group.rows.length);
}

export function statusChoices(groups: RowGroup[]) {
  return filters.map(({ id, label }) => {
    const count = rowCount(filterQueue(groups, id));
    return { id, count, label: label + ' · ' + count };
  });
}

export function inboxSections(incoming: RowGroup[], own: RowGroup[]) {
  const rows = incoming.flatMap((g) => g.rows);
  const split = (key: string, label: string, list: PullRow[]) =>
    list.length ? [{ key, label, rows: list }] : [];
  const requested = rows.filter(
    (r) => !r.item?.authorIsBot && r.item?.group === 'review_requested',
  );
  const working = (r: PullRow) => !!r.review && isWorking(r.review.state);
  const clear = (r: PullRow) =>
    r.item &&
    !r.item.draft &&
    !r.item.conflict &&
    !r.item.changesRequested &&
    r.item.checks === 'passing' &&
    !r.item.openThreads &&
    r.review?.state === 'done' &&
    !r.review.stale &&
    r.review.outcome === 'done' &&
    r.review.notChecked === 0 &&
    r.review.counts !== null &&
    Object.values(r.review.counts).every((n) => n === 0);
  const bots = rows.filter((r) => r.item?.authorIsBot);
  const linked = rows.filter((r) => !r.item && r.review?.state !== 'done');
  const history = rows.filter(
    (r) =>
      (r.item && !r.item.authorIsBot && r.item.group !== 'review_requested') ||
      r.review?.state === 'done',
  );
  return {
    review: [
      ...split(
        'asked',
        'Needs you',
        requested.filter((r) => !working(r) && !clear(r)),
      ),
      ...split('working', 'Spark is reviewing', requested.filter(working)),
      ...split('clear', 'Ready to approve', requested.filter(clear)),
      ...split('link', 'Reviewed from a link', linked),
    ],
    mine: own,
    bots: [
      ...split(
        'failed',
        'Checks failed',
        bots.filter((r) => r.item?.checks === 'failing'),
      ),
      ...split(
        'updates',
        'Bot updates',
        bots.filter((r) => r.item?.checks !== 'failing'),
      ),
    ],
    history: [
      ...split(
        'completed',
        'Completed by Spark',
        history.filter((r) => r.review?.state === 'done'),
      ),
      ...split(
        'reviewed',
        'Reviewed by you',
        history.filter((r) => r.review?.state !== 'done'),
      ),
    ],
  };
}
