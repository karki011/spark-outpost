import { expect, test } from '@playwright/test';
import {
  BUILD_REQUEST,
  chatRepo,
  type ChatRepo,
  projectChat,
  resetWithAgents,
  send,
  turnDone,
} from './project-chat-kit.ts';
import { WIDE, rail } from './chat-rail-kit.ts';

let repo: ChatRepo | null = null;

test.afterEach(() => {
  repo?.remove();
  repo = null;
});

test('nothing above the agents moves while prompts run, one after another', async ({ page }) => {
  test.setTimeout(180_000);
  await resetWithAgents();
  repo = chatRepo();
  await page.setViewportSize(WIDE);
  await projectChat(page, repo, 'Full auto');
  await send(page, `${BUILD_REQUEST} #build`);
  await expect(rail(page).getByRole('region', { name: 'Tools' })).toBeVisible();
  await turnDone(page);
  await rail(page).evaluate((section) => {
    const seen = new Set<string>();
    let frame = 0;
    const watch = window as unknown as { stopRailWatch: () => string[] };
    watch.stopRailWatch = () => {
      cancelAnimationFrame(frame);
      return [...seen];
    };
    const look = () => {
      const top = section.getBoundingClientRect().top;
      const tools = section.querySelector('.crail-tools')?.getBoundingClientRect();
      const card = section.querySelector('.crail-agent')?.getBoundingClientRect();
      seen.add(
        tools && card
          ? [tools.top - top, tools.height, card.height].map(Math.round).join(' ')
          : 'a section is missing',
      );
      frame = requestAnimationFrame(look);
    };
    look();
  });
  for (const text of ['Say hello', 'Say hello again']) {
    await send(page, text);
    await turnDone(page);
  }
  const seen = await page.evaluate(() =>
    (window as unknown as { stopRailWatch: () => string[] }).stopRailWatch(),
  );
  expect(seen).toEqual([expect.stringMatching(/^\d+ \d+ \d+$/)]);
});
