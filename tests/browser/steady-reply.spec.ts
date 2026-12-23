import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { send, turnDone } from './project-chat-kit.ts';

const SEND_URL = /\/api\/conversations\/[^/]+\/messages$/;
const WORDS = Array.from({ length: 50 }, (_, index) => `word${index}`).join(' ');
const CODE = '```ts\nconst ratio: number = 1;\n```';
const REPLY = '.thread section:last-of-type .msg.ai .md';

interface Held {
  held: { reply: Element; paragraph: Element; token: Element | null; selected: string };
}

interface Sampled {
  opacities: number[];
}

test.beforeEach(async ({ page }) => {
  test.slow();
  await resetTestDatabase({ onboarded: true, collapseTurns: true });
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
});

async function selectWhileStreaming(page: Page): Promise<string> {
  await expect(page.locator(REPLY)).toContainText('word5 ', { timeout: 20_000 });
  const selected = await page.evaluate((reply) => {
    const element = document.querySelector(reply)!;
    const paragraph = element.querySelector('p')!;
    const token = element.querySelector('.md-code .line span[style]');
    getSelection()!.selectAllChildren(paragraph);
    const text = getSelection()!.toString();
    (window as unknown as Held).held = { reply: element, paragraph, token, selected: text };
    return text;
  }, REPLY);
  await expect(page.locator('.msg.ai .mood').last()).not.toHaveText('done');
  return selected;
}

function heldAfter(page: Page) {
  return page.evaluate((reply) => {
    const { held } = window as unknown as Held;
    return {
      sameReply: held.reply === document.querySelector(reply),
      paragraph: held.paragraph.isConnected,
      token: held.token?.isConnected ?? null,
      selected: getSelection()!.toString(),
    };
  }, REPLY);
}

test('a reply keeps its elements, code colours and selected text when its steps fold away', async ({
  page,
}) => {
  await send(page, `Explain the divider #think\n\n${CODE}\n\n${WORDS}`);
  await expect(page.locator(`${REPLY} .md-code .line span[style]`).first()).toBeVisible({
    timeout: 20_000,
  });
  const selected = await selectWhileStreaming(page);
  expect(selected).toContain('This reply comes from the fake provider');
  await turnDone(page);
  await expect(page.getByRole('button', { name: /^Worked/ })).toBeVisible();

  expect(await heldAfter(page)).toEqual({
    sameReply: true,
    paragraph: true,
    token: true,
    selected,
  });
});

test('a reply that ends with choices keeps its elements and selected text', async ({ page }) => {
  await send(
    page,
    `Compare them #think\n\n${WORDS}\n\nWhich store should I use?\n\n- Postgres\n- SQLite`,
  );
  const selected = await selectWhileStreaming(page);
  await turnDone(page);
  await expect(page.getByRole('group', { name: 'Reply options' })).toBeVisible();

  expect(await heldAfter(page)).toEqual({
    sameReply: true,
    paragraph: true,
    token: null,
    selected,
  });
});

test('a sent message fades in once when the server answers late', async ({ page }) => {
  await page.route(SEND_URL, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });
  await page.evaluate(() => {
    const opacities: number[] = [];
    (window as unknown as Sampled).opacities = opacities;
    const sample = () => {
      const message = document.querySelector('.msg.me');
      if (message) opacities.push(Number(getComputedStyle(message).opacity));
      requestAnimationFrame(sample);
    };
    sample();
  });
  await send(page, 'Say it once');
  await expect(page.locator('.msg.me[data-message-id]')).toBeVisible({ timeout: 15_000 });
  await turnDone(page);

  const opacities = await page.evaluate(() => (window as unknown as Sampled).opacities);
  const shown = opacities.indexOf(1);
  expect(shown).toBeGreaterThan(0);
  expect(Math.min(...opacities.slice(shown))).toBe(1);
});
