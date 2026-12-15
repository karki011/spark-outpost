import { expect, it } from 'vitest';
import type { CampThreadRow } from '@spark-outpost/contracts';
import { atlasLayout, lodgesFor } from './atlas-model.ts';

function row(id: string, camp: string, parent?: string): CampThreadRow {
  return {
    id,
    title: id,
    camp: { id: camp, name: camp },
    status: 'done',
    startedBy: parent ? { id: parent, title: parent } : null,
    branch: null,
    pullRequest: null,
    provider: null,
    model: null,
    ranModel: null,
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

it('keeps camps with idle chats until their last open chat leaves the results', () => {
  const rows = [row('idle', 'a'), row('other', 'b')];
  expect(lodgesFor(rows).map((c) => c.id)).toEqual(['a', 'b']);
  expect(lodgesFor(rows.slice(1)).map((c) => c.id)).toEqual(['b']);
  expect(lodgesFor([])).toEqual([]);
});

it('puts requests and running chats first without changing list order', () => {
  const rows = [
    row('done', 'a'),
    { ...row('busy', 'a'), status: 'working' as const, workingSubagents: 28 },
    { ...row('ask', 'a'), status: 'needs_you' as const },
  ];
  const camps = lodgesFor(rows);
  const { sites } = atlasLayout(camps);
  expect(sites.map((s) => s.chats.map((chat) => chat.id))).toEqual([['ask', 'busy', 'done']]);
  expect(camps[0]?.chats[0]?.id).toBe('done');
  expect(sites[0]?.chats[1]?.workingSubagents).toBe(28);
});

it('only groups recorded cross-camp assignments with visible parents', () => {
  const { links } = atlasLayout(
    lodgesFor([
      row('parent', 'a'),
      row('child', 'a', 'parent'),
      row('one', 'b', 'parent'),
      row('two', 'b', 'parent'),
      row('missing', 'b', 'hidden'),
      { ...row('suggestion', 'b', 'parent'), startedByYou: true },
    ]),
  );
  expect(links).toEqual([{ source: 0, target: 1, count: 2 }]);
});
