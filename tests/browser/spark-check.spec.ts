import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addSpark, openSparkEditor, openSparksPage } from './crew-files-kit.ts';
import { resetTestDatabase } from './database.ts';
import { animationsSettled } from './settle.ts';

const SPARK = `Tally ${Date.now().toString(36)}`;
const DUTY = 'Tell me when a ticket of mine has sat in Review for two days.';

interface Summary {
  id: string;
  name: string;
}

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, catalog: true });
});

async function checksOf(page: Page): Promise<Summary[]> {
  const response = await page.request.get('/api/workflows');
  const { workflows } = (await response.json()) as { workflows: Summary[] };
  return workflows.filter((workflow) => workflow.name.startsWith(SPARK));
}

test.afterEach(async ({ page }) => {
  for (const workflow of await checksOf(page)) {
    await page.request.delete(`/api/workflows/${workflow.id}`, { data: {} });
  }
});

test('Check on a schedule makes a quiet one-step workflow and opens it in the editor', async ({
  page,
}) => {
  const sparkId = await addSpark(page, { name: SPARK, role: 'Watches tickets' });
  await openSparksPage(page);
  await page
    .locator('main.sparks')
    .getByRole('button', { name: new RegExp(`^Open ${SPARK}\\.`) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: SPARK })).toBeVisible();
  await openSparkEditor(page, SPARK, 'Setup');

  const opener = page.getByRole('button', { name: 'Check on a schedule…' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Check on a schedule' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('What to check')).toBeFocused();
  await expect(dialog).toContainText('Checks run only while Spark is open on your');
  await animationsSettled(page);
  const axe = await new AxeBuilder({ page }).include('.spk-check').analyze();
  expect(axe.violations).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  await opener.click();
  await dialog.getByRole('button', { name: 'Create check' }).click();
  await expect(dialog.getByText('Say what to check.')).toBeVisible();
  await expect(dialog.getByLabel('What to check')).toBeFocused();
  expect(await checksOf(page)).toEqual([]);

  await dialog.getByLabel('What to check').fill(DUTY);
  await dialog.getByLabel('Every').fill('1');
  await dialog.getByRole('radio', { name: 'Days' }).click();
  await dialog.getByRole('button', { name: 'Create check' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('tabpanel', { name: 'When it runs' })).toBeVisible();

  const [created] = await checksOf(page);
  expect(created?.name).toBe(`${SPARK} check`);
  const file = (await (await page.request.get(`/api/workflows/${created!.id}`)).json()) as {
    workflow: { steps: { sparkId: string; prompt: string }[] };
  };
  expect(file.workflow.steps).toHaveLength(1);
  expect(file.workflow.steps[0]).toMatchObject({ sparkId, prompt: DUTY });
  const schedule = (await (
    await page.request.get(`/api/workflows/${created!.id}/schedule`)
  ).json()) as { schedule: Record<string, unknown> };
  expect(schedule.schedule).toMatchObject({
    enabled: true,
    every: 1,
    unit: 'days',
    missed: 'skip',
  });
  const triggers = (await (
    await page.request.get(`/api/workflows/${created!.id}/triggers`)
  ).json()) as { triggers: Record<string, unknown> };
  expect(triggers.triggers).toMatchObject({ quietWhenClean: true });
});
