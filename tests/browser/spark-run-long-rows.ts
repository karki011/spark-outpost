import type { Page } from '@playwright/test';
import { seedChats } from './sidebar-seed.ts';

const LONG_TITLE =
  'Investigate intermittent failures in the authentication-service-token-refresh-handler integration suite';
const LONG_BRANCH =
  'spark/feature/migrate-billing-tables-to-the-new-ledger-schema-with-backfill-v2';
const LONG_MODEL = 'claude-sonnet-5-5-extended-thinking-preview';

export async function seedLongRuns(page: Page): Promise<void> {
  await seedChats([
    { title: LONG_TITLE, run: { status: 'running' } },
    { title: 'Migrate billing tables', run: { status: 'failed', error: 'Tests failed' } },
    { title: 'Waiting for a slot', run: { status: 'queued' } },
    { title: 'Fix login redirect', run: { status: 'succeeded' } },
  ]);
  await page.route('**/api/spark-run/runs?**', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as {
      runs: Record<string, unknown>[];
    };
    const runs = body.runs.map((run) => ({
      ...run,
      branch: LONG_BRANCH,
      model: LONG_MODEL,
      provider: 'claude',
      pullRequest: { number: 1234, state: 'open', url: 'https://example.com/pull/1234' },
      tags: [
        { key: 'source', value: 'jira-PLATFORM-48213-long-ticket-reference', derived: true },
        { key: 'team', value: 'payments-and-ledger-infrastructure', derived: false },
      ],
      measures: {
        ...(run.measures as Record<string, unknown>),
        costUsd: 12.3456,
        costSource: 'reported',
        workingMs: 4_980_000,
      },
    }));
    await route.fulfill({ response, json: { ...body, runs } });
  });
}

export async function overflowReport(page: Page): Promise<{ scroll: number; client: number }> {
  return page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
}
