import { expect, it } from 'vitest';
import { pageOf } from './search.ts';
import { SEARCH_FETCH_SIZE, SEARCH_PAGE_SIZE } from './source.ts';

const rows = (count: number) => Array.from({ length: count }, (_, index) => index);

it('lists a full page without calling it cut off', () => {
  const page = pageOf(rows(SEARCH_PAGE_SIZE));
  expect(page.tickets).toHaveLength(SEARCH_PAGE_SIZE);
  expect(page.truncated).toBe(false);
});

it('drops the extra row a source returns and says there are more', () => {
  const page = pageOf(rows(SEARCH_FETCH_SIZE));
  expect(page.tickets).toEqual(rows(SEARCH_PAGE_SIZE));
  expect(page.truncated).toBe(true);
});
