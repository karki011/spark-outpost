import { expect, test, type Locator, type Page } from '@playwright/test';
import { openTestDb, resetTestDatabase } from './database.ts';
import { openDestination } from './command-menu.ts';
import { seedChats } from './sidebar-seed.ts';

const QUESTION =
  'The fix is committed on this branch, but alfa still runs the old build. Deploy it to alfa now, or hold off until you have read the diff?';
const NOT_YET = 'Not yet (Recommended)';

const base = {
  required: false,
  otherValue: null,
  minimum: null,
  maximum: null,
  minLength: null,
  maxLength: null,
  minItems: null,
  maxItems: null,
  default: null,
};

const deploy = {
  ...base,
  key: 'question_0',
  kind: 'one',
  question: QUESTION,
  header: 'Deploy',
  noteKey: 'question_0_custom',
  options: [
    { value: NOT_YET, label: NOT_YET, description: 'Keep the change local for now.' },
    { value: 'Deploy to alfa', label: 'Deploy to alfa', description: 'Run the alfa deploy now.' },
  ],
};

const checks = {
  ...base,
  required: true,
  key: 'question_1',
  kind: 'many',
  question: 'Which checks should run before the push?',
  header: 'Checks',
  noteKey: 'question_1_custom',
  options: [
    { value: 'Lint', label: 'Lint', description: 'eslint over the changed packages.' },
    { value: 'Types', label: 'Types', description: 'tsc in every workspace.' },
  ],
};

const notify = {
  ...base,
  key: 'question_2',
  kind: 'one',
  question: 'Who should hear about it?',
  header: 'Notify',
  noteKey: 'question_2_custom',
  options: [
    { value: 'Nobody', label: 'Nobody', description: 'You will check it yourself.' },
    { value: 'The team', label: 'The team', description: 'One line in the channel.' },
  ],
};

type Field = typeof deploy;

async function seedQuestions(fields: Field[]): Promise<void> {
  const message = fields.length === 1 ? fields[0]!.question : 'A few details';
  await seedChats([
    {
      title: 'Fix the reminder on alfa',
      run: { status: 'awaiting_approval', provider: 'claude' },
      approval: {
        kind: 'clarify',
        title: message,
        checkpoint: {
          kind: 'clarify',
          question: message,
          reason: '',
          agent: 'Claude',
          questions: fields.map((asked) => ({
            question: asked.question,
            header: asked.header,
            options: asked.options.map((option) => option.label),
            descriptions: asked.options.map((option) => option.description),
            default: '',
            pick: asked.kind === 'many' ? 'many' : 'one',
            freeText: true,
          })),
        },
        payload: { form: { message, fields } },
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

async function openCard(page: Page, fields: Field[], name: string): Promise<Locator> {
  await resetTestDatabase({ onboarded: true });
  await seedQuestions(fields);
  await page.goto('/');
  await openDestination(page, 'Home');
  await page.getByRole('button', { name: /^Answer: / }).click();
  const card = page.getByRole('group', { name });
  await expect(card).toBeVisible({ timeout: 20_000 });
  return card;
}

const one = (page: Page) => openCard(page, [deploy], 'Claude has a question');
const three = (page: Page) => openCard(page, [deploy, checks, notify], 'Claude has questions');
const own = (card: Locator) => card.getByRole('textbox', { name: 'Something else' });

test.describe('on a computer', () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  test('one question is plain text above a quiet list it names, with Skip as the only button', async ({
    page,
  }) => {
    const card = await one(page);
    const answers = card.getByRole('radiogroup', { name: QUESTION });
    await expect(answers.getByRole('radio')).toHaveCount(2);
    await expect(answers.getByText(QUESTION)).toHaveCount(0);
    await expect(card.getByText(QUESTION)).toHaveCSS('font-weight', '400');
    const notYet = answers.getByRole('radio', { name: 'Not yet Recommended' });
    await expect(notYet).toHaveAccessibleDescription('Keep the change local for now.');
    await expect(answers).not.toContainText('(Recommended)');
    await expect(own(card)).toHaveAttribute('placeholder', 'Something else');
    await expect(card.getByRole('button')).toHaveText(['Skip']);
    await expect(card.getByRole('button', { name: 'Previous question' })).toHaveCount(0);
    await expect(page.locator('.thread')).not.toContainText('Asking for your input');

    await notYet.focus();
    await page.keyboard.press('Tab');
    await expect(own(card)).toBeFocused();
    await page.keyboard.type('Run it');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('locally 2');
    await expect(own(card)).toHaveValue('Run it\nlocally 2');
    await expect(answers.getByRole('radio', { checked: true })).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(card.getByRole('button', { name: 'Send' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(card.getByRole('button', { name: 'Skip' })).toBeFocused();
    await own(card).fill('');
    await expect(card.getByRole('button', { name: 'Send' })).toHaveCount(0);
  });

  test('clicking an answer to one question sends it, and the card shrinks to the answer', async ({
    page,
  }) => {
    const card = await one(page);
    await card.getByText('Keep the change local for now.').click();
    const answered = page.getByRole('group', { name: QUESTION });
    await expect(answered.getByRole('status')).toHaveText('Answered.Not yet');
    await expect(answered.getByRole('radio')).toHaveCount(0);
    expect((await answered.boundingBox())!.height).toBeLessThan(90);
  });

  test('several questions show one at a time: a pick moves on, the pager goes back and keeps answers', async ({
    page,
  }) => {
    const card = await three(page);
    const previous = card.getByRole('button', { name: 'Previous question' });
    const next = card.getByRole('button', { name: 'Next question' });
    await expect(card.getByText('1 of 3')).toHaveAttribute('aria-live', 'polite');
    await expect(previous).toBeDisabled();
    await expect(card.getByText(checks.question)).toHaveCount(0);

    await card.getByRole('radio', { name: 'Deploy to alfa' }).click();
    await expect(card.getByText('2 of 3')).toBeVisible();
    await expect(card.getByText(QUESTION)).toHaveCount(0);
    const lint = card.getByRole('checkbox', { name: 'Lint' });
    await expect(lint).toBeFocused();
    await lint.check();
    await card.getByRole('checkbox', { name: 'Types' }).check();
    await expect(card.getByText('2 of 3')).toBeVisible();
    await own(card).fill('e2e');

    await previous.click();
    await expect(card.getByRole('radio', { name: 'Deploy to alfa' })).toBeChecked();
    await page.keyboard.press('ArrowRight');
    await expect(lint).toBeChecked();
    await expect(card.getByRole('checkbox', { name: 'Types' })).toBeChecked();
    await expect(own(card)).toHaveValue('e2e');

    await card.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(card.getByText('3 of 3')).toBeVisible();
    await expect(next).toBeDisabled();
    await expect(card.getByRole('button', { name: 'Send' })).toHaveCount(1);
    await page.keyboard.press('2');
    const answered = page.getByRole('group', { name: 'Claude has questions' });
    await expect(answered.getByRole('status')).toContainText('Answered.');
    await expect(answered).toContainText(`${QUESTION} → Deploy to alfa`);
    await expect(answered).toContainText(`${checks.question} → Lint, Types — plus: e2e`);
    await expect(answered).toContainText(`${notify.question} → The team`);
  });

  test('sending with a required question unanswered jumps back to it, and answering it sends', async ({
    page,
  }) => {
    const card = await three(page);
    await card.getByRole('button', { name: 'Next question' }).click();
    await card.getByRole('button', { name: 'Next question' }).click();
    await card.getByRole('radio', { name: 'Nobody' }).click();
    await expect(card.getByText('2 of 3')).toBeVisible();
    await expect(card.getByRole('status')).toHaveText('Answer this to send');
    await expect(card.getByRole('checkbox', { name: 'Lint' })).toBeFocused();
    await page.keyboard.press('2');
    await expect(card.getByRole('status')).toHaveCount(0);
    await page.keyboard.press('Enter');
    const answered = page.getByRole('group', { name: 'Claude has questions' });
    await expect(answered.getByRole('status')).toContainText('Answered.');
    await expect(answered).toContainText(`${checks.question} → Types`);
    await expect(answered).toContainText(`${notify.question} → Nobody`);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('rows, the pager and the buttons are at least 44px tall and fit the screen', async ({
    page,
  }) => {
    const card = await three(page);
    await card.locator('.ask-opt').last().tap();
    await card.getByRole('checkbox', { name: 'Lint' }).check();
    const targets = [
      card.locator('.ask-opt').first(),
      card.locator('.ask-opt').last(),
      card.locator('.ask-own'),
      card.getByRole('button', { name: 'Previous question' }),
      card.getByRole('button', { name: 'Next question' }),
      card.getByRole('button', { name: 'Next', exact: true }),
      card.getByRole('button', { name: 'Skip' }),
    ];
    for (const target of targets) {
      const box = (await target.boundingBox())!;
      expect(Math.round(box.height)).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
    const input = (await own(card).boundingBox())!;
    const skip = (await card.getByRole('button', { name: 'Skip' }).boundingBox())!;
    expect(Math.abs(input.y + input.height / 2 - (skip.y + skip.height / 2))).toBeLessThan(12);
  });
});
