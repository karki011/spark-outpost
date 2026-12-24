import { expect, test } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { seedChats } from './sidebar-seed.ts';

test.beforeEach(async ({ page }) => {
  await resetTestDatabase({ onboarded: true });
  await seedChats([
    {
      title: 'Review the login flow',
      message: 'Use Redis for sessions',
      run: { provider: 'claude', status: 'running' },
    },
  ]);
  await openChats(page);
  await page.getByRole('navigation', { name: 'Camps' }).getByText('Review the login flow').click();
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
});
test('a side question uses chat context, keeps follow-ups separate and quotes only on request', async ({
  page,
}) => {
  const draft = page.getByRole('textbox', { name: 'Message' });
  await draft.fill('Keep my draft');
  await page.getByRole('button', { name: /^Chat actions/ }).click();
  await page.getByRole('menuitem', { name: /Ask aside/ }).click();
  const box = page.getByRole('textbox', { name: 'Side question' });
  await expect(box).toBeFocused();
  const ask = async (question: string) => {
    const sent = page.waitForRequest((r) => r.url().endsWith('/composer/aside'));
    await box.fill(question);
    await box.press('Enter');
    const answer = page.getByText('Example answer to ' + question, { exact: true });
    await expect(answer).toBeVisible();
    return (await sent).postDataJSON();
  };
  const first = await ask('Why Redis?');
  expect(first.context).toEqual([{ role: 'user', content: 'Use Redis for sessions' }]);
  expect(first.history).toEqual([]);
  const second = await ask('What are the alternatives?');
  expect(second.history).toHaveLength(2);
  await expect(draft).toHaveValue('Keep my draft');
  await page.getByRole('button', { name: 'Add to draft' }).last().click();
  await expect(box).toBeHidden();
  await expect(draft).toHaveValue('Keep my draft');
  await page
    .getByRole('group', { name: 'Quotes' })
    .getByRole('button', { name: 'Ask aside', exact: true })
    .click();
  await expect(page.getByText(/Example answer to What are the alternatives/).first()).toBeVisible();
});
test('Escape discards a side exchange and returns to the composer', async ({ page }) => {
  const draft = page.getByRole('textbox', { name: 'Message' });
  await draft.press(
    (await page.evaluate(() => navigator.platform.includes('Mac'))) ? 'Meta+;' : 'Control+;',
  );
  const box = page.getByRole('textbox', { name: 'Side question' });
  await expect(box).toBeFocused();
  await box.press('Escape');
  await expect(box).toBeHidden();
  await expect(draft).toBeFocused();
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
});
test('a secret stays out of the provider and can be corrected', async ({ page }) => {
  await page.getByRole('button', { name: /^Chat actions/ }).click();
  await page.getByRole('menuitem', { name: /Ask aside/ }).click();
  const box = page.getByRole('textbox', { name: 'Side question' });
  await box.fill('deploy with ghp_abcdefghijklmnopqrstuvwxyz0123 please');
  await box.press('Enter');
  await expect(page.getByText(/Possible secret/)).toBeVisible();
  await box.fill('Explain the login');
  await box.press('Enter');
  await expect(page.getByText('Example answer to Explain the login')).toBeVisible();
});

test('closing while waiting cancels the request without sending to the main chat', async ({
  page,
}) => {
  const draft = page.getByRole('textbox', { name: 'Message' });
  await draft.fill('Save this');
  let finish!: () => void;
  const waiting = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route('**/composer/aside', async (route) => {
    await waiting;
    await route.abort();
  });
  await page.getByRole('button', { name: /^Chat actions/ }).click();
  await page.getByRole('menuitem', { name: /Ask aside/ }).click();
  const box = page.getByRole('textbox', { name: 'Side question' });
  await box.fill('Why?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(box).toBeFocused();
  await expect(page.getByText('Answering…')).toBeVisible();
  await box.press('Escape');
  finish();
  await expect(box).toBeHidden();
  await expect(draft).toHaveValue('Save this');
});

test('resize from the bottom left, fit the pane, and reset without losing the question', async ({
  page,
}) => {
  await page.getByRole('button', { name: /^Chat actions/ }).click();
  await page.getByRole('menuitem', { name: /Ask aside/ }).click();
  const panel = page.getByRole('dialog', { name: 'Ask aside' });
  const box = panel.getByRole('textbox');
  await box.fill('Keep my question');
  const grip = panel.getByRole('button', { name: 'Resize side chat' });
  const before = (await panel.boundingBox())!;
  const handle = (await grip.boundingBox())!;
  await page.mouse.move(handle.x + 12, handle.y + 12);
  await page.mouse.down();
  await page.mouse.move(handle.x - 108, handle.y + 132, { steps: 5 });
  await page.mouse.up();
  const after = (await panel.boundingBox())!;
  expect(after.width).toBeCloseTo(before.width + 120, 0);
  expect(after.height).toBeCloseTo(before.height + 120, 0);
  expect(after.x + after.width).toBeCloseTo(before.x + before.width, 0);
  await grip.press('ArrowRight');
  expect((await panel.boundingBox())!.width).toBeCloseTo(after.width - 24, 0);
  await grip.press('Enter');
  expect(await panel.boundingBox()).toEqual(before);
  await grip.press('ArrowLeft');
  await page.setViewportSize({ width: 390, height: 600 });
  await expect(panel).toBeInViewport({ ratio: 0.99 });
  await expect(box).toHaveValue('Keep my question');
});
