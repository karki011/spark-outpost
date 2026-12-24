import { z } from 'zod';
import { GITHUB_PAGE_SIZE } from '../ship/github/pull-reads.ts';
import type { GitHubConnection } from '../ship/github/connection.ts';

export const MAX_PAGES = 5;
export const MAX_REVIEWS = MAX_PAGES * GITHUB_PAGE_SIZE;

export async function pages<T>(
  connection: GitHubConnection,
  path: string,
  schema: z.ZodType<T>,
  action: string,
): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const list = await connection.get(
      `${path}?per_page=${GITHUB_PAGE_SIZE}&page=${page}`,
      z.array(schema),
      action,
    );
    all.push(...list);
    if (list.length < GITHUB_PAGE_SIZE) break;
  }
  return all;
}
