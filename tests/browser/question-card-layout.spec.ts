import { expect, test, type Locator, type Page } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { seedChats } from './sidebar-seed.ts';

const QUESTION =
  'The fix is committed on this branch, but alfa still runs the old build. Deploy it to alfa now, or hold off until you have read the diff?';
const NOT_YET = 'Not yet (Recommended)';

const field = {
  key: 'question_0',
  kind: 'one',
  question: QUESTION,
  header: 'Deploy',
  options: [
    { value: NOT_YET, label: NOT_YET, description: 'Keep the change local for now.' },
    { value: 'Deploy to alfa', label: 'Deploy to alfa', description: 'Run the alfa deploy now.' },
  ],
  required: false,
  noteKey: 'question_0_custom',
  otherValue: null,
  minimum: null,
  maximum: null,
  minLength: null,
  maxLength: null,
  minItems: null,
  maxItems: null,
  default: null,
};

async function seedQuestion(): Promise<void> {
  await seedChats([
    {
      title: 'Fix the reminder on alfa',
      run: { status: 'awaiting_approval', provider: 'claude' },
      approval: {
        kind: 'clarify',
        title: QUESTION,
        checkpoint: {
          kind: 'clarify',
          question: QUESTION,
          reason: '',
          agent: 'Claude',
          questions: [
            {
              question: QUESTION,
              header: field.header,
              options: field.options.map((option) => option.label),
              descriptions: field.options.map((option) => option.description),
              default: '',
              pick: 'one',
              freeText: true,
            },
          ],
        },
        payload: { form: { message: QUESTION, fields: [field] } },
        options: [
          { optionId: 'answer', name: 'Send', kind: 'allow_once' },
          { optionId: 'finish', name: 'Skip', kind: 'reject_once' },
        ],
      },
    },
  ]);
  const db = openTestDb();
  try {
    const { rows } = await db.query<{ run_id: string; tool_call_id: string }>(
      'SELECT run_id, tool_call_id FROM approvals',
    );
    const asked = rows[0]!;
    const step = {
      type: 'STEP_STARTED',
      stepName: 'Asking for your input',
      timestamp: Date.now(),
      metadata: { spark: { toolCallId: asked.tool_call_id, toolName: 'AskUserQuestion' } },
    };
    await db.query(`INSERT INTO run_events (run_id, seq, type, payload) VALUES ($1, 3, $2, $3)`, [
      asked.run_id,
      step.type,
      JSON.stringify(step),
    ]);
  } finally {
    await db.end();
  }
}

async function openCard(page: Page): Promise<Locator> {
  await page.goto('/');
  await page.getByRole('button', { name: /^Answer: / }).click();
  const card = page.getByRole('group', { name: 'Claude has a question' });
  await expect(card).toBeVisible({ timeout: 20_000 });
  return card;
}

test.beforeEach(async () => {
  await resetTestDatabase({ onboarded: true });
  await seedQuestion();
});

test('the question is text above a radio group it names, with described answers and a labelled field', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const card = await openCard(page);
  const answers = card.getByRole('radiogroup', { name: QUESTION });
  await expect(answers.getByRole('radio')).toHaveCount(2);
  await expect(answers.getByText(QUESTION)).toHaveCount(0);
  await expect(card.getByText(QUESTION)).toHaveCSS('font-weight', '400');
  await expect(card.getByText('Deploy', { exact: true })).toBeVisible();

  const notYet = answers.getByRole('radio', { name: 'Not yet Recommended' });
  await expect(notYet).toHaveAccessibleDescription('Keep the change local for now.');
  await expect(answers).not.toContainText('(Recommended)');
  await expect(answers.getByRole('radio', { name: 'Deploy to alfa' })).toBeVisible();
  await expect(card.getByRole('textbox', { name: 'Something else' })).toBeVisible();
  await expect(page.locator('.thread')).not.toContainText('Asking for your input');
});

test('keys pick, Tab moves from the answers to the field to the buttons, and Send waits for an answer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const card = await openCard(page);
  const notYet = card.getByRole('radio', { name: 'Not yet Recommended' });
  const deploy = card.getByRole('radio', { name: 'Deploy to alfa' });
  const own = card.getByRole('textbox', { name: 'Something else' });
  const send = card.getByRole('button', { name: 'Send' });
  await expect(send).toBeDisabled();

  await notYet.focus();
  await page.keyboard.press('Enter');
  await expect(card.getByRole('status')).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(own).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(card.getByRole('button', { name: 'Skip' })).toBeFocused();

  await notYet.focus();
  await page.keyboard.press('2');
  await expect(deploy).toBeChecked();
  await expect(send).toBeEnabled();
  await deploy.focus();
  await page.keyboard.press('ArrowUp');
  await expect(notYet).toBeChecked();
  await expect(notYet).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(send).toBeFocused();

  await own.focus();
  await page.keyboard.type('Run it');
  await expect(notYet).not.toBeChecked();
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('locally 2');
  await expect(own).toHaveValue('Run it\nlocally 2');
  await expect(deploy).not.toBeChecked();
  await own.fill('');
  await expect(send).toBeDisabled();

  await notYet.check();
  await notYet.press('Enter');
  const answered = page.getByRole('group', { name: QUESTION });
  await expect(answered.getByRole('status')).toHaveText('Answered.Not yet');
  await expect(answered.getByRole('radio')).toHaveCount(0);
  const box = (await answered.boundingBox())!;
  expect(box.height).toBeLessThan(90);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('answers, the field and the buttons are at least 44px tall and fit the screen', async ({
    page,
  }) => {
    const card = await openCard(page);
    const targets = [
      card.locator('.ask-opt').first(),
      card.locator('.ask-opt').last(),
      card.getByRole('textbox', { name: 'Something else' }),
      card.getByRole('button', { name: 'Send' }),
      card.getByRole('button', { name: 'Skip' }),
    ];
    for (const target of targets) {
      const box = (await target.boundingBox())!;
      expect(Math.round(box.height)).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
    await card.locator('.ask-opt').last().tap();
    await expect(card.getByRole('radio', { name: 'Deploy to alfa' })).toBeChecked();
    await expect(card.getByRole('button', { name: 'Send' })).toBeEnabled();
  });
});
