import { expect, test, type Page } from '@playwright/test';
import { crewFileSchema, sparkFolderSchema } from '../../packages/contracts/src/crew-files.ts';
import { workflowRunSchema } from '../../packages/contracts/src/crew-run.ts';
import { workflowFileSchema } from '../../packages/contracts/src/crew-workflow.ts';
import { openFold } from './crew-editor-kit.ts';
import { addSpark, openSparkEditor, openSparksPage } from './crew-files-kit.ts';
import { resetTestDatabase } from './database.ts';
import { openFromMore } from './navigation.ts';

const WORKFLOW_NAME = `Review ${Date.now().toString(36)}`;
const WORKFLOW_ID = WORKFLOW_NAME.toLowerCase().replace(' ', '-');

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, catalog: true });
});

test.afterEach(async ({ page }) => {
  await page.request.delete(`/api/workflows/${WORKFLOW_ID}`, { data: {} });
});

async function pickSpark(page: Page, picker: string, spark: string) {
  await page.getByRole('button', { name: picker, exact: true }).click();
  await page
    .getByRole('menu', { name: picker })
    .getByRole('menuitemradio', { name: new RegExp(`^${spark}`) })
    .click();
}

async function settledRun(page: Page) {
  let latest: unknown = null;
  await expect
    .poll(
      async () => {
        const response = await page.request.get(`/api/workflows/${WORKFLOW_ID}/runs`);
        const { runs } = (await response.json()) as { runs: unknown[] };
        latest = runs[0] ?? null;
        return latest === null ? 'none' : workflowRunSchema.parse(latest).status;
      },
      { timeout: 90_000 },
    )
    .not.toMatch(/^(none|running)$/);
  return workflowRunSchema.parse(latest);
}

test('a Spark with a skill and a two-step workflow are built on the page and run through the real routes', async ({
  page,
}) => {
  const security = await addSpark(page, { name: 'Security', role: 'Finds risky changes' });
  await addSpark(page, { name: 'Comment', role: 'Writes review comments' });

  await openSparksPage(page);
  await page
    .locator('main.sparks')
    .getByRole('button', { name: /^Open Security\./ })
    .click();
  await openSparkEditor(page, 'Security', 'Setup');
  await page.getByRole('button', { name: 'Edit instructions' }).click();
  await page
    .getByRole('textbox', { name: /^Contents of / })
    .fill('Review the diff for injection and secret handling problems.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.spk-editor-h').getByRole('status')).toContainText('Saved');

  await page.getByRole('button', { name: 'New skill' }).click();
  const skill = page.getByRole('form', { name: 'New skill' });
  await skill.getByLabel('Name').fill('dependency-audit');
  await skill.getByLabel('Description').fill('Check changed dependencies.');
  await skill.getByRole('button', { name: 'Create skill' }).click();
  await expect(
    page.getByRole('heading', { name: 'skills/dependency-audit/SKILL.md' }),
  ).toBeVisible();

  const instructions = crewFileSchema.parse(
    await (await page.request.get(`/api/teammates/${security}/files?path=SPARK.md`)).json(),
  );
  expect(instructions.text).toContain('injection');
  const folder = sparkFolderSchema.parse(
    await (await page.request.get(`/api/teammates/${security}/folder`)).json(),
  );
  expect(folder.skills).toEqual([
    { name: 'dependency-audit', description: 'Check changed dependencies.' },
  ]);
  expect(folder.problems).toEqual([]);

  await page.getByRole('button', { name: 'Back to Security' }).click();
  await page.getByRole('button', { name: 'All Sparks' }).click();
  await page.getByRole('tab', { name: /^Workflows/ }).click();
  await page.getByRole('button', { name: 'New workflow' }).first().click();
  const form = page.getByRole('form', { name: 'New workflow' });
  await form.getByRole('textbox', { name: 'Name' }).fill(WORKFLOW_NAME);
  await form.getByRole('button', { name: 'Open in editor' }).click();
  const open = page.getByRole('region', { name: `Workflow ${WORKFLOW_NAME}` });
  await pickSpark(page, 'Add the first step', 'Security');
  await pickSpark(page, 'Add a stage', 'Comment');
  await open.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(open.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

  const saved = workflowFileSchema.parse(
    await (await page.request.get(`/api/workflows/${WORKFLOW_ID}`)).json(),
  );
  expect(saved.workflow.steps.map((step) => step.dependsOn)).toEqual([[], ['security']]);

  await open.getByRole('button', { name: 'Run', exact: true }).click();
  await page.getByRole('menu', { name: 'Run' }).getByRole('menuitem', { name: 'Run now' }).click();
  const runView = page.getByRole('region', { name: `Run of ${WORKFLOW_NAME}` });
  await expect(runView).toBeVisible();
  const run = await settledRun(page);
  expect(run.source).toBe('manual');
  expect(run.steps.map((step) => [step.stepId, step.state])).toEqual([
    ['security', 'succeeded'],
    ['comment', 'succeeded'],
  ]);
  expect(run.status).toBe('succeeded');

  await expect(runView.getByRole('status').filter({ hasText: '2 of 2 steps done' })).toBeVisible();
  await runView.getByRole('button', { name: 'Back to the workflow' }).click();

  await open.getByRole('tab', { name: /^When it runs/ }).click();
  await openFold(page, 'More ways to start');
  const onCommit = open.getByRole('switch', { name: 'A new commit on the branch' });
  await onCommit.click();
  await open.getByRole('switch', { name: 'Run on a schedule' }).click();
  await open.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(open.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await expect(open.locator('[data-chip]')).toHaveCount(2);
  const stored = (await (
    await page.request.get(`/api/workflows/${WORKFLOW_ID}/triggers`)
  ).json()) as {
    triggers: { commit: boolean };
  };
  expect(stored.triggers.commit).toBe(true);

  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('button', { name: /^Home/ }).click();
  await expect(open).toHaveCount(0);
  await openFromMore(page, 'Sparks');
  await expect(open.getByRole('tab', { name: /^When it runs/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(onCommit).toHaveAttribute('aria-checked', 'true');

  await open.getByRole('button', { name: 'Workflows' }).click();
  const row = page.getByRole('list', { name: 'Workflows' }).getByRole('listitem');
  await expect(row).toContainText(WORKFLOW_NAME);
  await expect(row.locator('[data-chip]')).toHaveCount(2);
});
