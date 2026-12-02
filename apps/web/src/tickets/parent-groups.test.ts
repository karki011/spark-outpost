import { describe, expect, it } from 'vitest';
import type { TicketSourceId } from '@spark-outpost/contracts';
import { groupByParent } from './parent-groups.ts';

const row = (key: string, parent: string | null, source: TicketSourceId = 'jira') => ({
  key,
  ticket: { source, parentRef: parent ? { key: parent, title: `${parent} title` } : null },
});

const shape = (rows: ReturnType<typeof row>[]) =>
  groupByParent(rows).map((item) =>
    item.kind === 'row' ? item.entry.key : `${item.parent.key}[${item.entries.map((e) => e.key)}]`,
  );

describe('groupByParent', () => {
  it('groups tickets that share a parent where the first of them sits', () => {
    expect(
      shape([row('A-1', 'A-70'), row('B-1', null), row('A-2', 'A-70'), row('A-3', 'A-61')]),
    ).toEqual(['A-70[A-1,A-2]', 'B-1', 'A-3']);
  });

  it('leaves a ticket alone under its parent as a plain row', () => {
    expect(shape([row('A-1', 'A-70'), row('A-2', 'A-61')])).toEqual(['A-1', 'A-2']);
  });

  it('never groups the same key from two sources', () => {
    expect(shape([row('A-1', 'P-1', 'jira'), row('A-2', 'P-1', 'linear')])).toEqual(['A-1', 'A-2']);
  });
});
