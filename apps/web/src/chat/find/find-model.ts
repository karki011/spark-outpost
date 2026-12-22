import type { FoundCount } from '../../ui/find-count.ts';

export const FIND_BREAK = '\u0000';

const ACCENTS = /[\u0300-\u036f]/g;
const SPACE = /\s/;
const BEYOND_ASCII = /\P{ASCII}/u;
const CLUSTERS = /\P{M}[\p{M}\u1160-\u11ff]*|\p{M}+/gu;

export interface FindText {
  folded: string;
  starts: readonly number[];
  length: number;
}

export interface FindSpan {
  start: number;
  end: number;
}

export interface FindSource<Id> {
  id: Id;
  text: FindText;
}

export interface FindMatch<Id> extends FindSpan {
  id: Id;
}

export interface FindPlace<Id> {
  id: Id;
  start: number;
}

export type FindDirection = 1 | -1;

function foldCluster(cluster: string): string {
  const lower = cluster.toLowerCase();
  if (!BEYOND_ASCII.test(lower)) return lower;
  return lower.normalize('NFD').replace(ACCENTS, '').replaceAll('ς', 'σ').normalize('NFC');
}

export function indexFindText(text: string): FindText {
  const folded: string[] = [];
  const starts: number[] = [];
  let at = 0;
  for (const [cluster] of text.matchAll(CLUSTERS)) {
    if (SPACE.test(cluster)) {
      if (folded.at(-1) !== ' ') {
        folded.push(' ');
        starts.push(at);
      }
    } else {
      for (const unit of foldCluster(cluster).split('')) {
        folded.push(unit);
        starts.push(at);
      }
    }
    at += cluster.length;
  }
  return { folded: folded.join(''), starts, length: text.length };
}

export function foldFindQuery(query: string): string {
  const { folded } = indexFindText(query.replaceAll(FIND_BREAK, ''));
  return folded.trim() === '' ? '' : folded;
}

function endOf(text: FindText, last: number): number {
  let next = last + 1;
  while (next < text.starts.length && text.starts[next] === text.starts[last]) next += 1;
  return text.starts[next] ?? text.length;
}

export function findSpans(text: FindText, foldedQuery: string): FindSpan[] {
  if (foldedQuery === '') return [];
  const spans: FindSpan[] = [];
  let from = text.folded.indexOf(foldedQuery);
  while (from !== -1) {
    const next = from + foldedQuery.length;
    spans.push({ start: text.starts[from]!, end: endOf(text, next - 1) });
    from = text.folded.indexOf(foldedQuery, next);
  }
  return spans;
}

export function findMatches<Id>(
  sources: readonly FindSource<Id>[],
  query: string,
): FindMatch<Id>[] {
  const folded = foldFindQuery(query);
  return sources.flatMap(({ id, text }) =>
    findSpans(text, folded).map((span) => ({ id, ...span })),
  );
}

export function stepMatch(
  count: number,
  current: number | null,
  direction: FindDirection,
): number | null {
  if (count === 0) return null;
  if (current === null) return direction === 1 ? 0 : count - 1;
  return (current + direction + count) % count;
}

export function matchFrom<Id>(
  matches: readonly FindMatch<Id>[],
  order: readonly Id[],
  from: FindPlace<Id> | null,
): number | null {
  if (matches.length === 0) return null;
  if (from === null) return 0;
  const places = new Map(order.map((id, index) => [id, index]));
  const place = places.get(from.id);
  if (place === undefined) return 0;
  const index = matches.findIndex((match) => {
    const at = places.get(match.id) ?? -1;
    return at > place || (at === place && match.start >= from.start);
  });
  return index === -1 ? matches.length - 1 : index;
}

export function keepMatch<Id>(
  matches: readonly FindMatch<Id>[],
  current: number | null,
  place: FindPlace<Id> | null,
): number | null {
  if (matches.length === 0) return null;
  if (current === null || place === null) return 0;
  let kept: number | null = null;
  for (const [index, match] of matches.entries()) {
    if (match.id !== place.id) continue;
    const distance = Math.abs(match.start - place.start);
    if (kept === null || distance < Math.abs(matches[kept]!.start - place.start)) kept = index;
  }
  return kept ?? Math.min(current, matches.length - 1);
}

export function foundCount(matches: number, current: number | null): FoundCount {
  return { active: current === null ? 0 : current + 1, matches };
}
