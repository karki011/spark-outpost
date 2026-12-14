import type { GroupedItem, LiveItem, Row, RowItem, ToolTone } from './turn-rows.ts';

const GROUPED_TONES = new Set<ToolTone>(['read', 'search', 'edit', 'run', 'tool']);

function groupable(item: RowItem): item is GroupedItem {
  if (item.kind === 'command') return item.command.status !== 'running';
  if (item.kind === 'thought') return item.step.status !== 'open';
  if (item.kind !== 'tool' || item.callout) return false;
  return item.status !== 'open' && GROUPED_TONES.has(item.tone);
}

function isCallout(row: Row): boolean {
  return row.kind === 'tool' && Boolean(row.callout);
}

function isLive(item: RowItem): item is LiveItem {
  if (item.kind === 'command') return item.command.status === 'running';
  if (item.kind === 'thought') return !item.detailsOnly && item.step.status === 'open';
  if (item.kind === 'tool') return item.status === 'open';
  return false;
}

function grouped(items: GroupedItem[]): Row[] {
  const steps = items.filter((item) => item.kind !== 'thought');
  if (steps.length < 2) return items;
  return [{ kind: 'group', key: `group-${items[0]!.key}`, items, live: null }];
}

function withLiveTail(rows: Row[]): Row[] {
  const last = rows.at(-1);
  const before = rows.at(-2);
  if (
    !last ||
    before?.kind !== 'group' ||
    last.kind === 'group' ||
    last.kind === 'pullReads' ||
    !isLive(last)
  )
    return rows;
  if (isCallout(last)) return rows;
  return [...rows.slice(0, -2), { ...before, live: last }];
}

export function groupRows(items: readonly RowItem[]): Row[] {
  const rows: Row[] = [];
  let run: GroupedItem[] = [];
  for (const item of items) {
    if (item.kind === 'command' && item.command.command === 'spark: spark_pr') {
      rows.push(...grouped(run));
      run = [];
      const match = /^Pull request( #\d+)? · (.+)$/.exec(item.command.description ?? '');
      const number = match?.[1] ?? '';
      const read = { section: match?.[2] ?? 'Pull request', status: item.command.status };
      const previous = rows.at(-1);
      if (previous?.kind === 'pullReads' && previous.number === number) previous.reads.push(read);
      else rows.push({ kind: 'pullReads', key: item.key, number, reads: [read] });
      continue;
    }
    if (groupable(item)) {
      run.push(item);
      continue;
    }
    rows.push(...grouped(run), item);
    run = [];
  }
  rows.push(...grouped(run));
  return withLiveTail(rows);
}
