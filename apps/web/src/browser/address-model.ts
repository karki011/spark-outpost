import {
  SEARCH_ENGINES,
  addressToUrl,
  searchUrl,
  type BrowserSearchEngine,
} from '@spark-outpost/contracts';

export interface SearchRow {
  title: string;
  detail: string;
  url: string;
}

export function searchRow(
  engine: BrowserSearchEngine | null,
  typed: string | null,
): SearchRow | null {
  const text = (typed ?? '').trim();
  if (engine === null || text === '' || addressToUrl(text) !== null) return null;
  const name = SEARCH_ENGINES[engine].label;
  return {
    title: `Search ${name} for “${text}”`,
    detail: `Sends what you typed to ${name}`,
    url: searchUrl(engine, text),
  };
}

export function restAddress(url: string): string {
  if (!url.startsWith('https://')) return url;
  const shown = url.slice('https://'.length);
  return shown.endsWith('/') && !shown.slice(0, -1).includes('/') ? shown.slice(0, -1) : shown;
}
