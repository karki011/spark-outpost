import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { runSql, SEED_TITLE, seedTrackedPulls } from './pr-tracking-seed.ts';

const RENAME = 'https://github.com/acme/widgets/pull/2933';
const DROPDOWN = 'https://github.com/acme/widgets/pull/2935';
const OTHER_TITLE = 'Month dropdown';

interface Link {
  url: string;
  pull?: unknown;
}

async function mention(conversationId: string, url: string, title: string) {
  await runSql(
    `INSERT INTO task_links (id, task_id, kind, url, title, source)
     SELECT $1, id, 'pr', $2, $3, 'agent_text' FROM tasks WHERE conversation_id = $4`,
    [randomUUID(), url, title, conversationId],
  );
}

async function otherChat(conversationId: string): Promise<string> {
  const id = randomUUID();
  await runSql(
    `INSERT INTO conversations (id, workspace_id, title, seen_at, created_at, updated_at)
     SELECT $1, workspace_id, $2, now(), now() - interval '1 day', now() - interval '1 day'
     FROM conversations WHERE id = $3`,
    [id, OTHER_TITLE, conversationId],
  );
  return id;
}

async function stubPullFacts(page: Page, other: string) {
  await page.route(/\/api\/tasks\/[^/]+$/, async (route) => {
    const response = await route.fetch();
    const json = (await response.json()) as { links: Link[] };
    json.links = json.links.map((link) => {
      if (link.url === RENAME) return { ...link, pull: { openedIn: null, trackable: true } };
      if (link.url === DROPDOWN) {
        const openedIn = { conversationId: other, title: OTHER_TITLE };
        return { ...link, pull: { openedIn, trackable: false } };
      }
      return link;
    });
    await route.fulfill({ response, json });
  });
  const posts: unknown[] = [];
  await page.route(/\/api\/conversations\/[^/]+\/pull-requests\/track$/, (route) => {
    posts.push(route.request().postDataJSON());
    return route.fulfill({ json: { watches: [] } });
  });
  return posts;
}

async function openLinks(page: Page) {
  const panel = page.locator('#work-panel');
  const show = page.getByRole('button', { name: 'Show work panel' });
  await expect(panel.or(show).first()).toBeVisible();
  if (!(await panel.isVisible())) await show.click();
  await panel.getByRole('tab', { name: 'Links' }).click();
  return panel;
}

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
});

test('a mentioned pull request can be tracked here, and one another chat has names that chat', async ({
  page,
}) => {
  const { conversationId } = await seedTrackedPulls([]);
  await mention(conversationId, RENAME, 'Projects rename');
  await mention(conversationId, DROPDOWN, 'Month dropdown');
  const other = await otherChat(conversationId);
  const posts = await stubPullFacts(page, other);

  await openChats(page);
  await expect(page.locator('.chat-title')).toHaveText(SEED_TITLE);
  const panel = await openLinks(page);
  await expect(panel).toContainText('Mentioned by the agent');

  const trackRename = panel.getByRole('button', { name: 'Track pull request #2933 in this chat' });
  await expect(trackRename).toBeVisible();
  await expect(
    panel.getByRole('button', { name: 'Track pull request #2935 in this chat' }),
  ).toHaveCount(0);
  await expect(
    panel.getByRole('button', { name: 'Work on pull request #2935 in this chat' }),
  ).toHaveCount(0);
  const opened = panel.getByRole('button', { name: `Opened in ${OTHER_TITLE}, open that chat` });
  await expect(opened).toBeVisible();

  await trackRename.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => posts).toEqual([{ url: RENAME }]);

  await opened.click();
  await expect(page.locator('.chat-title')).toHaveText(OTHER_TITLE);
});
