import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { crew, editor, saveButton, selectStep, stepRow } from './crew-editor-kit.ts';
import { fakeWorkflowApi, PANEL_PATH, step } from './crew-flows-kit.ts';
import { resetTestDatabase } from './database.ts';
import { animationsSettled } from './settle.ts';
import { PACKAGED } from './stub-config.ts';

const SHOTS = 'test-results/crew-workflow-agents';

test.skip(
  PACKAGED || Boolean(process.env.SPARK_WEB_BUILD),
  'the Workflows panel is mounted only by the dev-server preview page',
);

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true, catalog: true });
});

async function shots(page: Page, name: string) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await animationsSettled(page);
    await page.screenshot({ path: `${SHOTS}/${name}-${scheme}.png` });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

async function choose(page: Page, picker: string, item: string) {
  await page.getByRole('button', { name: picker, exact: true }).click();
  await page
    .getByRole('menu', { name: picker })
    .getByRole('menuitemradio', { name: new RegExp(`^${item}`) })
    .click();
}

test('a workflow default and a step override are saved, shown on the cards and named in order', async ({
  page,
}) => {
  const sparks = await crew(page);
  const api = await fakeWorkflowApi(page, Object.values(sparks));
  api.put({
    id: 'review',
    name: 'Review',
    steps: [step('security', sparks.security), step('lint', sparks.lint)],
  });
  await page.goto(PANEL_PATH);
  await page.getByRole('button', { name: 'Edit Review' }).click();
  const open = editor(page, 'Review');
  const row = open.getByRole('region', { name: 'Agent for every step' });
  await expect(row).toContainText('Workflow default');
  await expect(stepRow(page, 'security')).toContainText('The chat’s agent');

  await page.getByRole('button', { name: 'Agent for every step', exact: true }).click();
  const agents = page.getByRole('menu', { name: 'Agent for every step' });
  await expect(agents.getByRole('menuitemradio', { name: /^Codex/ })).toBeDisabled();
  await expect(agents.getByRole('menuitemradio', { name: /^Codex/ })).toContainText('Not set up');
  await agents.getByRole('menuitemradio', { name: /^Claude/ }).click();
  await choose(page, 'Model for every step', 'Sonnet 5');
  await expect(stepRow(page, 'security')).toContainText('Workflow default');
  await expect(stepRow(page, 'security')).toContainText('Claude · Sonnet 5');

  const lint = await selectStep(page, 'lint', 'Lint');
  await expect(lint).toContainText(
    'Order: a run’s own choice, then this step, then the workflow default, then the Spark’s own settings.',
  );
  await choose(page, 'Model for Lint', 'Opus 5.5');
  await choose(page, 'Effort for Lint', 'high');
  await expect(stepRow(page, 'lint')).toContainText('Step override');
  await expect(stepRow(page, 'lint')).toContainText('Claude · Opus 5.5 · High');
  await expect(stepRow(page, 'security')).toContainText('Workflow default');
  const results = await new AxeBuilder({ page }).include('.wf-panel').analyze();
  expect(results.violations).toEqual([]);
  await shots(page, 'overrides');

  await saveButton(page, 'Review').click();
  await expect(open.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  const saved = api.files.get('review')?.workflow;
  expect(saved?.agent).toEqual({ provider: 'claude', model: 'sonnet' });
  expect(saved?.steps[0]?.agent).toBeUndefined();
  expect(saved?.steps[1]?.agent).toEqual({ model: 'opus[1m]', effort: 'high' });

  await lint.getByRole('button', { name: 'Use the workflow default' }).click();
  await expect(stepRow(page, 'lint')).toContainText('Workflow default');
  await row.getByRole('button', { name: 'Clear' }).click();
  await expect(stepRow(page, 'lint')).toContainText('The chat’s agent');
  await saveButton(page, 'Review').click();
  await expect(open.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  const cleared = api.files.get('review')?.workflow;
  expect(cleared?.agent).toBeUndefined();
  expect(cleared?.steps[1]?.agent).toBeUndefined();
});

test('a step naming an agent that isn’t set up says steps fail and links to set it up', async ({
  page,
}) => {
  const sparks = await crew(page);
  const api = await fakeWorkflowApi(page, Object.values(sparks));
  api.put({
    id: 'swap',
    name: 'Swap',
    steps: [{ ...step('security', sparks.security), agent: { provider: 'codex' } }],
  });
  await page.goto(PANEL_PATH);
  await page.getByRole('button', { name: 'Edit Swap' }).click();
  const open = editor(page, 'Swap');
  await expect(open.getByText('Codex isn’t set up')).toBeVisible();
  await expect(open.getByRole('button', { name: 'Set it up' })).toBeVisible();
  await expect(stepRow(page, 'security')).toContainText('Step override');
});
